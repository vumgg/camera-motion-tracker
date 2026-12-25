"""Local, image-free camera tracks for any Three.js scene."""

import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

import argparse
import json
import sys
from pathlib import Path
import tempfile
import cv2 as cv
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.optimize import least_squares
from features import collect
from solve import reconstruct, common, rotation_path


def slide(frames, K, horizon, ticks):
    """Short, nearly level strafes with too few long tracks for triangulation.
    Fit constant sideways speed + yaw across rows, with equal weight per row.
    Unlike the general solve, translation is expressed in camera heights.
    """
    observations = []
    for i in range(1, len(frames)):
        if ticks[i] == ticks[i - 1]:
            continue
        _, a, b = common(frames[i - 1], frames[i])
        if len(a):
            observations.append(np.c_[a, b - a])
    if not observations:
        raise ValueError("No features in lateral shot")
    x, y, dx, dy = np.concatenate(observations).T
    f = K[0, 0]
    A = np.column_stack([y - horizon * K[1, 2] * 2, 1 + ((x - K[0, 2]) / f) ** 2])
    bins = (y * 7 / K[1, 2]).astype(int)
    surface = A[:, 0] >= 0
    if surface.sum() < 10:
        raise ValueError("Too few ground features for lateral solve")
    counts = np.bincount(bins[surface], minlength=16)[bins]
    weights = surface / np.sqrt(np.maximum(2, counts))
    fit = least_squares(
        lambda q: weights * (A @ q - dx), [0, 0], loss="soft_l1", f_scale=0.35
    )
    rate, turn = fit.x
    elapsed = ticks - ticks[0]
    R = Rotation.from_euler("y", (elapsed * turn / f)[:, None]).as_matrix()
    C = np.zeros((len(frames), 3))
    C[:, 0] = -elapsed * rate
    return (
        R,
        C,
        dict(
            model="lateral",
            matches=int(surface.sum()),
            medianStepErrorPx=round(
                float(np.median(abs((A @ fit.x - dx)[surface]))), 3
            ),
        ),
    )


def span(spec, n):
    # Half-open frame ranges, so the same cut can end one interval and start another.
    fields = spec.split(":")
    if not 2 <= len(fields) <= 6:
        raise ValueError("Expected START:STOP[:IN:OUT:ANCHOR:MODEL]")
    a, b = map(int, fields[:2])
    first = int(fields[2]) if len(fields) > 2 else a
    end = int(fields[3]) if len(fields) > 3 else b
    anchor = int(fields[4]) if len(fields) > 4 else (first + end - 1) // 2
    kind = fields[5] if len(fields) > 5 else "auto"
    if not 0 <= a <= first <= anchor < end <= b <= n or kind not in (
        "auto",
        "rotate",
        "lateral",
    ):
        raise ValueError("Invalid range or model in " + spec)
    return a, b, first, end, anchor, kind


def segments(data, options):
    frames = data["frames"]
    fps = data["fps"]
    n = len(frames)
    if options.shot:
        return [span(s, n) for s in options.shot]
    # Reject isolated feature losses. Preserve the timing of blank handles.
    cuts = [0]
    for i in data["cuts"][1:]:
        if i - cuts[-1] >= max(10, fps * 0.65) and n - i >= max(10, fps * 0.65):
            cuts.append(i)
    cuts.append(n)
    pieces = []
    for a, b in zip(cuts, cuts[1:]):
        good = [i for i in range(a, b) if len(frames[i][0]) >= 8]
        if not good:
            pieces.append((a, b, a, b, a, "rotate"))
            continue
        # Keep the sparse systems bounded for long takes. Adjacent windows
        # share points and are registered before exporting a continuous shot.
        pieces.append(
            (a, b, good[0], good[-1] + 1, (good[0] + good[-1]) // 2, options.model)
        )
    return pieces


def solve_windowed(frames, K, fps):
    width = max(80, round(fps * 10))
    overlap = max(15, round(fps * 1.5))
    if len(frames) <= width + overlap:
        return reconstruct(frames, K, fps)
    R, C, info = reconstruct(frames[:width], K, fps)
    entries = [info]
    while len(R) < len(frames):
        offset = len(R) - overlap
        stop = min(offset + width, len(frames))
        if len(frames) - stop < overlap:
            stop = len(frames)
        rot, pos, meta = reconstruct(frames[offset:stop], K, fps)
        entries.append(meta)
        pivot = overlap // 2
        t = offset + pivot
        basis = R[t].T @ rot[pivot]
        rot = rot @ basis.T
        base = np.linalg.norm(C[-overlap:] - C[t], axis=1)
        new = np.linalg.norm(pos[:overlap] - pos[pivot], axis=1)
        reliable = (new > 0.0005) & (base > 0.0005)
        scale = (
            np.clip(np.median(base[reliable] / new[reliable]), 0.2, 5.0)
            if reliable.sum() >= 4
            else 1
        )
        pos = (pos - pos[pivot]) @ basis.T * scale + C[t]
        R = np.concatenate([R[:t], rot[pivot:]])
        C = np.concatenate([C[:t], pos[pivot:]])
    return R, C, dict(model="windowed", windows=entries)


def export_shot(data, seg, K, options):
    a, b, l, h, ref, model = seg
    frames = data["frames"][l:h]
    fps = data["fps"]
    ticks = np.ones(b - a, dtype=int)
    if options.repeat:
        period, phase = map(int, options.repeat.split(":"))
        if period < 2 or not 0 <= phase < period:
            raise ValueError("Bad repeat cadence")
        ticks[np.arange(a, b) % period == phase] = 0
    ticks = np.cumsum(ticks)
    time = ticks[l - a : h - a]
    cv.setRNGSeed(425)
    if model == "rotate":
        R, C, stats = rotation_path(frames, K)
    elif model == "lateral":
        R, C, stats = slide(frames, K, options.horizon, time)
    else:
        R, C, stats = solve_windowed(frames, K, fps)
    # Convert world-to-camera OpenCV (right, down, forward) into Three.js
    # camera-to-world (right, up, back), relative to the chosen neutral frame.
    axes = np.diag([1.0, -1.0, -1.0])
    index = ref - l
    Q = axes @ R[index] @ R.transpose(0, 2, 1) @ axes
    P = (C - C[index]) @ R[index].T @ axes
    sample, idx = np.unique(time, return_index=True)
    P = P[idx]
    rotations = Rotation.from_matrix(Q[idx]).as_quat()
    for k in range(1, len(rotations)):
        if rotations[k] @ rotations[k - 1] < 0:
            rotations[k] *= -1
    values = np.column_stack([P, rotations])
    # Filter solved jitter in unique-frame time, *before* restoring held frames.
    if options.smooth > 0 and len(values) > 4:
        if len(values) > 10:
            med = median_filter(values, size=(3, 1), mode="nearest")
            diff = np.abs(values - med)
            limit = 4 * np.median(np.abs(np.diff(values, axis=0)), axis=0) + 0.00015
            values = np.where(diff > limit, med, values)
        values = gaussian_filter1d(values, options.smooth, axis=0, mode="nearest")
    out = values[np.clip(ticks - sample[0], 0, len(values) - 1)]
    if options.shot and len(values) > 4:
        # Only extend motion through explicitly marked fades/dissolves.
        window = min(len(values), max(4, round(fps * 0.3)))
        for at, side in [(0, 1), (-1, -1)]:
            process = (ticks - sample[at]) * side < 0
            if not process.any():
                continue
            v = values[::side][:window]
            speed = np.polyfit(np.arange(window) * side, v, 1)[0]
            out[process] = values[at] + (ticks[process] - sample[at])[:, None] * speed
    rot = Rotation.from_quat(out[:, 3:])
    base = rot[ref - a].inv()
    pos = base.apply(out[:, :3] - out[ref - a, :3])
    quat = (base * rot).as_quat()
    samples = np.round(np.column_stack([pos, quat]), 8)
    if not np.isfinite(samples).all():
        raise ValueError("Unstable camera solve. Try a shorter range.")
    print(f"Frames {a} to {b - 1} | {stats}", flush=True)
    return dict(
        start=a,
        end=b,
        observed=[l, h],
        anchor=ref,
        stats=stats,
        samples=samples.tolist(),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--out", type=Path, default=Path("src/tracks/imported.json"))
    parser.add_argument(
        "--vfov", type=float, default=38, help="vertical field of view in degrees"
    )
    parser.add_argument(
        "--size", type=int, default=960, help="tracking image long side"
    )
    parser.add_argument(
        "--smooth",
        type=float,
        default=0.68,
        help="Gaussian sigma in unique frames, 0 for raw",
    )
    parser.add_argument(
        "--model", choices=["auto", "rotate", "lateral"], default="auto"
    )
    parser.add_argument(
        "--horizon",
        type=float,
        default=0.4,
        help="horizon as a fraction of height for lateral mode",
    )
    parser.add_argument(
        "--repeat", help="period:phase for known duplicate frames, e.g. 6:3"
    )
    parser.add_argument(
        "--shot",
        action="append",
        help="START:STOP[:IN:OUT:ANCHOR:MODEL] in frames. Repeat for more shots.",
    )
    opt = parser.parse_args()
    if (
        not 5 < opt.vfov < 165
        or not 240 <= opt.size <= 4096
        or not 0 <= opt.smooth <= 30
    ):
        parser.error("Check lens, frame size or smoothing")
    if opt.out.resolve() == opt.video.resolve() or opt.out.suffix.lower() != ".json":
        parser.error("Output must be a separate JSON file")
    data = collect(opt.video, opt.size)
    if not any(len(p) > 8 for _, p in data["frames"]):
        raise ValueError(
            "Not enough trackable detail. Use sharper footage or a wider shot."
        )
    w, h = data["size"]
    f = (h / 2) / np.tan(np.deg2rad(opt.vfov / 2))
    K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
    intervals = segments(data, opt)
    if (
        intervals[0][0] != 0
        or intervals[-1][1] != len(data["frames"])
        or any(
            b1 < a2 or a2 <= a1 or b2 <= b1
            for (a1, b1, *_), (a2, b2, *_) in zip(intervals, intervals[1:])
        )
    ):
        parser.error(
            "Explicit shots must cover the full clip in order. Overlap for dissolves."
        )
    result = dict(
        version=1,
        fps=round(data["fps"], 6),
        frames=len(data["frames"]),
        sourceSize=data["source"],
        trackingSize=data["size"],
        verticalFov=opt.vfov,
        axes="Three.js camera-local +X right, +Y up, -Z forward",
        sample="x y z qx qy qz qw",
        shots=[export_shot(data, s, K, opt) for s in intervals],
    )
    opt.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=opt.out.parent, delete=False
    ) as stream:
        json.dump(result, stream, allow_nan=False, separators=(",", ":"))
    os.replace(stream.name, opt.out)
    print("Wrote " + str(opt.out))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, cv.error) as error:
        sys.exit("Camera tracker: " + str(error))
