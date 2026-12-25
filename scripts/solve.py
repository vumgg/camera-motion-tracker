"""Monocular camera solve using a calibrated pinhole, sparse landmarks and robust BA.
Camera convention inside the solver is OpenCV, p_camera = R @ p_world + t.
"""

import cv2 as cv
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve
from scipy.spatial.transform import Rotation, Slerp


def common(one, two):
    fields, a, b = np.intersect1d(
        one[0], two[0], assume_unique=True, return_indices=True
    )
    return fields, one[1][a], two[1][b]


def rotation_fit(a, b, K):
    if len(a) < 5:
        return np.eye(3)
    rays = [(np.c_[p, np.ones(len(p))] @ np.linalg.inv(K).T) for p in (a, b)]
    u, v = (p / np.linalg.norm(p, axis=1)[:, None] for p in rays)
    wt = np.ones(len(u))
    for _ in range(5):
        A, _, B = np.linalg.svd((v * wt[:, None]).T @ u)
        A[:, -1] *= np.linalg.det(A @ B)
        R = A @ B
        wt = 1 / (1 + np.sum((u @ R.T - v) ** 2, axis=1) * (K[0, 0] / 2.0) ** 2)
    return R


def rotation_path(frames, K):
    rotations = [np.eye(3)]
    errors = []
    for frame, last in zip(frames[1:], frames):
        _, a, b = common(last, frame)
        r = rotation_fit(a, b, K)
        rotations.append(r @ rotations[-1])
        if len(a) > 4:
            p = np.c_[a, np.ones(len(a))] @ (K @ r @ np.linalg.inv(K)).T
            errors.append(np.median(np.linalg.norm(p[:, :2] / p[:, 2:] - b, axis=1)))
    return (
        np.array(rotations),
        np.zeros((len(frames), 3)),
        dict(
            model="orientation",
            pairs=len(errors),
            medianStepErrorPx=round(float(np.median(errors)), 3) if errors else None,
        ),
    )


def triangulate(a, b, U, V, K, limit):
    if not len(a):
        return np.empty((0, 3)), np.empty(0, bool)
    q = cv.triangulatePoints(K @ U, K @ V, a.T.astype(float), b.T.astype(float)).T
    X = q[:, :3] / np.where(abs(q[:, 3:4]) < 1e-12, 1e-12, q[:, 3:4])
    valid = np.ones(len(a), bool)
    for pose, p in ((U, a), (V, b)):
        proj = X @ pose[:, :3].T + pose[:, 3]
        valid &= proj[:, 2] > 0.04
        proj = proj @ K.T
        valid &= (
            np.sum((proj[:, :2] / np.maximum(proj[:, 2:], 1e-8) - p) ** 2, axis=1)
            < limit**2
        )
    return X, valid


def start_pair(frames, K):
    n = len(frames)
    candidates = []
    for center in [0.48, 0.34, 0.63, 0.22, 0.76]:
        for span in sorted(
            set([max(1, n // 3), max(1, n // 5), max(1, n // 9), 2]), reverse=True
        ):
            i = max(0, int(round(center * (n - 1) - span * 0.5)))
            j = min(n - 1, i + span)
            ids, a, b = common(frames[i], frames[j])
            if len(a) < 25:
                continue
            E, mask = cv.findEssentialMat(
                a, b, K, method=cv.RANSAC, prob=0.997, threshold=1.2, maxIters=1100
            )
            if E is None or E.shape != (3, 3):
                continue
            support, R, t, keep = cv.recoverPose(E, a, b, K, mask=mask)
            if support < 18 or support / len(a) < 0.22:
                continue
            U, V = np.eye(3, 4), np.c_[R, t]
            X, valid = triangulate(a, b, U, V, K, 2.6)
            valid &= keep.ravel().astype(bool)
            if valid.sum() < 18:
                continue
            med = np.median(X[valid, 2])
            score = (
                valid.sum()
                * min(1.0, (j - i) / 4)
                * np.clip((20 / med) ** 0.65, 0.32, 1.45)
            )
            score *= 1 - 0.25 * abs(center - 0.5)
            candidates.append((score, i, j, V, X[valid], ids[valid]))
    if not candidates:
        return None
    return max(candidates, key=lambda a: a[0])


def pnp(frame, landmarks, K, guess, threshold):
    ids, px = frame
    good = np.isfinite(landmarks[ids, 0])
    if good.sum() < 8:
        return None
    X = landmarks[ids[good]]
    p = px[good].astype(float)
    r0 = cv.Rodrigues(guess[:, :3].copy())[0]
    t0 = guess[:, 3].copy().reshape(3, 1)
    try:
        ok, r, t, keep = cv.solvePnPRansac(
            X,
            p,
            K,
            None,
            r0,
            t0,
            True,
            iterationsCount=130,
            reprojectionError=threshold,
            confidence=0.998,
            flags=cv.SOLVEPNP_ITERATIVE,
        )
    except cv.error:
        return None
    if not ok or keep is None or len(keep) < max(7, 0.16 * len(p)):
        return None
    for scale in (1.15, 0.63, 0.4):
        proj = cv.projectPoints(X, r, t, K, None)[0].reshape(-1, 2)
        error = np.linalg.norm(proj - p, axis=1)
        inlier = error < max(1.2, threshold * scale)
        if inlier.sum() >= 7:
            r, t = cv.solvePnPRefineLM(X[inlier], p[inlier], K, None, r, t)
    return np.c_[cv.Rodrigues(r)[0], t]


def grow(frames, poses, landmarks, K, added):
    # Seed new landmarks with the widest currently available baseline.
    for j in sorted(poses, key=lambda k: -abs(k - added)):
        if abs(j - added) < 2:
            continue
        ix, a, b = common(frames[added], frames[j])
        fresh = np.isnan(landmarks[ix, 0])
        if fresh.sum() == 0:
            break
        ix = ix[fresh]
        X, ok = triangulate(a[fresh], b[fresh], poses[added], poses[j], K, 3.2)
        ok &= np.linalg.norm(X, axis=1) < 110
        landmarks[ix[ok]] = X[ok]


def optimize(poses, landmarks, frames, K, pinned):
    # Block sparse Gauss-Newton updates in the tangent space of each camera.
    cams = np.array(sorted(poses))
    pose = np.array([poses[k] for k in cams])
    obs = [frames[j] for j in cams]
    camera = np.repeat(np.arange(len(pose)), [len(k) for k, _ in obs])
    pt = np.concatenate([k for k, _ in obs])
    pixels = np.concatenate([p for _, p in obs])
    use = np.isfinite(landmarks[pt, 0]) & (np.bincount(pt)[pt] >= 3)
    if use.sum() < 36:
        return
    camera, pt, pixels = camera[use], pt[use], pixels[use]
    ids, pt = np.unique(pt, return_inverse=True)
    X = landmarks[ids].copy()
    f = K[0, 0]
    n = 6 * len(pose)
    width = n + 3 * len(X)
    cols = np.column_stack(
        [camera[:, None] * 6 + np.arange(6), n + pt[:, None] * 3 + np.arange(3)]
    )
    cols = np.repeat(cols, 2, axis=0).ravel()
    rows = np.repeat(np.arange(len(pt) * 2), 9)
    frozen = np.flatnonzero(cams == pinned)[0] * 6
    for k, robust in enumerate((4.8, 3.5, 2.8, 2.2, 1.7, 1.4, 1.15, 1.0, 1.0, 1.0)):
        R = pose[camera, :, :3]
        Y = (R @ X[pt, :, None]).squeeze(-1) + pose[camera, :, 3]
        z = Y[:, 2]
        x, y = (Y[:, :2] / np.maximum(0.001, z[:, None])).T
        resid = pixels - (np.column_stack([x, y]) * f + K[:2, 2])
        weights = 1 / np.sqrt(1 + np.sum(resid * resid, axis=1) / robust**2)
        weights[z <= 0.04] = 0
        iz = 1 / np.maximum(0.001, z)
        T = np.zeros((len(pt), 2, 3))
        T[:, 0, 0] = T[:, 1, 1] = iz
        T[:, 0, 2] = -x * iz
        T[:, 1, 2] = -y * iz
        A = np.zeros_like(T)
        A[:, 0, :] = np.column_stack([-x * y, 1 + x * x, -y])
        A[:, 1, :] = np.column_stack([-1 - y * y, x * y, x])
        J = np.concatenate([A, T, T @ R], axis=2) * (weights * f)[:, None, None]
        M = coo_matrix((J.ravel(), (rows, cols)), shape=(len(pt) * 2, width)).tocsr()
        H = M.T @ M
        damp = max(0.0000004, 0.00018 * 0.36**k) * np.maximum(1, H.diagonal())
        damp[frozen : frozen + 6] = 1.0e15
        step = spsolve(H + diags(damp), M.T @ (resid * weights[:, None]).ravel())
        if not np.isfinite(step).all():
            break
        change = step[:n].reshape(-1, 6)
        pose = Rotation.from_rotvec(change[:, :3]).as_matrix() @ pose
        pose[:, :, 3] += change[:, 3:]
        X += step[n:].reshape(-1, 3)
    poses.update(zip(cams, pose))
    landmarks[ids] = X


def reconstruct(frames, K, fps, detail=False):
    """Keyframe reconstruction, then robust pose refinement on every decoded frame."""
    n = len(frames)
    if n < 10:
        return rotation_path(frames, K)
    stride = max(1, int(round(fps / 5.5)))
    keys = np.unique(np.r_[np.arange(0, n, stride), n - 1])
    sub = [frames[j] for j in keys]
    pair = start_pair(sub, K)
    if pair is None:
        return rotation_path(frames, K)
    _, i, j, V, X, ids = pair
    if detail:
        print("seed", keys[i], keys[j], len(ids), "median depth", np.median(X[:, 2]))
    poses = {i: np.eye(3, 4), j: V}
    count = 1 + max((int(ix[-1]) if len(ix) else -1) for ix, _ in frames)
    landmarks = np.full((count, 3), np.nan)
    landmarks[ids] = X
    remaining = set(range(len(keys))) - set(poses)
    while remaining:
        l = max(
            sorted(remaining),
            key=lambda k: np.sum(np.isfinite(landmarks[sub[k][0], 0])),
        )
        remaining.remove(l)
        nearby = min(poses, key=lambda k: abs(k - l))
        P = pnp(sub[l], landmarks, K, poses[nearby], 5.2)
        if P is not None:
            poses[l] = P
            grow(sub, poses, landmarks, K, l)
    if detail:
        print("reconstructed", len(poses), "of", len(keys), "keys")
    if len(poses) < max(3, 0.66 * len(keys)):
        return rotation_path(frames, K)
    optimize(poses, landmarks, sub, K, i)
    valid = np.array(sorted(poses))
    kframes = keys[valid]
    seq = np.array([poses[k] for k in valid])
    ref = np.nanmedian(landmarks[ids, 2])
    nominal = np.linalg.norm(seq[:, :, 3], axis=1)
    if not np.isfinite(ref) or ref <= 0 or np.max(nominal) > 4 * ref:
        return rotation_path(frames, K)
    centers, rotations, accepted, errors, total = [], [], [], [], []
    for k, frame in enumerate(frames):
        guess = seq[np.argmin(abs(kframes - k))]
        P = pnp(frame, landmarks, K, guess, 3.25)
        if P is None:
            continue
        center = -P[:, :3].T @ P[:, 3]
        guess_center = -guess[:, :3].T @ guess[:, 3]
        if np.linalg.norm(center - guess_center) > ref * 0.17:
            continue
        ix, xy = frame
        Y = landmarks[ix] @ P[:, :3].T + P[:, 3]
        p = Y @ K.T
        err = np.linalg.norm(p[:, :2] / np.maximum(0.001, p[:, 2:]) - xy, axis=1)
        good = (err < 3.25) & (Y[:, 2] > 0)
        if good.sum() < 7:
            continue
        errors.extend(err[good])
        total.append(good.sum())
        centers.append(center)
        rotations.append(P[:, :3])
        accepted.append(k)
    if len(accepted) < n * 0.62:
        return rotation_path(frames, K)
    ts = np.arange(n)
    R = Slerp(accepted, Rotation.from_matrix(rotations))(
        np.clip(ts, accepted[0], accepted[-1])
    ).as_matrix()
    C = (
        np.array([np.interp(ts, accepted, axis) for axis in np.array(centers).T]).T
        / ref
    )
    info = dict(
        model="perspective",
        solvedFrames=len(accepted),
        keyframes=len(poses),
        medianInliers=int(np.median(total)),
        medianReprojectionPx=round(float(np.median(errors)), 3),
    )
    return R, C, info
