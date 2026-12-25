"""Subpixel feature trajectories. Frames are decoded locally and discarded immediately."""

import sys
from pathlib import Path

import cv2 as cv
import numpy as np


def collect(filename, size=960, maximum=550):
    source = cv.VideoCapture(str(Path(filename).resolve()))
    if not source.isOpened():
        raise ValueError("Could not open the clip. Try a local H.264 MP4 or MOV.")
    fps = source.get(cv.CAP_PROP_FPS)
    if not 0.01 < fps < 1000:
        raise ValueError("Missing or invalid frame rate")
    count = int(source.get(cv.CAP_PROP_FRAME_COUNT))
    cv.setNumThreads(3)
    cv.setRNGSeed(425)
    points = np.zeros((0, 2), np.float32)
    ids = np.zeros(0, np.int32)
    next_id = 0
    frames, cuts = [], [0]
    params = dict(
        winSize=(23, 23),
        maxLevel=3,
        criteria=(cv.TERM_CRITERIA_EPS | cv.TERM_CRITERIA_COUNT, 24, 0.01),
    )
    last = None
    while True:
        ok, rgb = source.read()
        if not ok:
            break
        index = len(frames)
        if index == 0:
            height, width = rgb.shape[:2]
            s = min(1.0, size / max(height, width))
            w, h = round(width * s), round(height * s)
            mindist = max(round(min(w, h) / 37), 6)
        gray = cv.cvtColor(
            cv.resize(rgb, (w, h), interpolation=cv.INTER_AREA), cv.COLOR_BGR2GRAY
        )
        light = gray[::8, ::8]
        lo, hi = np.percentile(light, [1, 99])
        blank = hi - lo < 9
        if not blank:
            # Compensate for changing exposure without temporal denoising.
            scale = min(4, 220 / (hi - lo))
            gray = cv.convertScaleAbs(
                gray, alpha=scale, beta=max(-lo * scale + 15, -10)
            )
        before = len(points)
        if before and not blank:
            nxt, found, _ = cv.calcOpticalFlowPyrLK(last, gray, points, None, **params)
            back, reverse, _ = cv.calcOpticalFlowPyrLK(gray, last, nxt, None, **params)
            x, y = nxt.T
            good = (
                (found.ravel() > 0)
                & (reverse.ravel() > 0)
                & (np.sum((points - back) ** 2, axis=1) < 0.72**2)
                & (x > 4)
                & (x < w - 4)
                & (y > 4)
                & (y < h - 4)
            )
            if good.sum() >= 18:
                # Local moving objects and incorrect optical flow generally
                # disagree with the epipolar geometry of the static background.
                _, keep = cv.findFundamentalMat(
                    points[good], nxt[good], cv.FM_RANSAC, 0.83, 0.995, 300
                )
                if keep is not None and keep.sum() > good.sum() * 0.52:
                    good[good.copy()] = keep.ravel().astype(bool)
            if before >= 32 and good.sum() < max(8, before * 0.135):
                cuts.append(index)
                good[:] = False
            points, ids = nxt[good], ids[good]
        elif blank:
            if before and index != cuts[-1]:
                cuts.append(index)
            points, ids = points[:0], ids[:0]
        if not blank and (len(points) < 0.74 * maximum or index % 9 == 0):
            mask = np.full_like(gray, 255)
            rim = 6
            mask[:rim] = mask[-rim:] = mask[:, :rim] = mask[:, -rim:] = 0
            for x, y in np.rint(points).astype(int):
                cv.circle(mask, (x, y), mindist, 0, -1)
            if len(points) < maximum:
                add = cv.goodFeaturesToTrack(
                    gray, maximum - len(points), 0.002, mindist, mask=mask, blockSize=5
                )
                if add is not None:
                    points = np.concatenate((points, add.reshape(-1, 2)))
                    ids = np.concatenate(
                        (ids, np.arange(next_id, next_id + len(add), dtype=np.int32))
                    )
                    next_id += len(add)
        frames.append((ids.copy(), points.copy()))
        last = gray
        if index % 90 == 0:
            print(
                f"Tracking frame {index + 1} of {count or '?'}",
                file=sys.stderr,
                flush=True,
            )
    source.release()
    if len(frames) < 2:
        raise ValueError("The clip must contain at least two readable frames.")
    return dict(frames=frames, cuts=cuts, fps=fps, size=(w, h), source=(width, height))
