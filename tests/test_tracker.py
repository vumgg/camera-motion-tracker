"""Run with python -m unittest discover -s tests. No video files are needed."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import track
import numpy as np
from scipy.spatial.transform import Rotation


def synthetic_clip(positions, orientations):
    """Project fixed landmarks using Three.js axes, looking toward negative Z."""
    rng = np.random.default_rng(257)
    points = rng.uniform([-1.5, -0.9, -13], [1.5, 0.9, -5], size=(100, 3))
    ids = np.arange(len(points), dtype=np.int32)
    focal = 180 / np.tan(np.deg2rad(19))
    frames = []
    for origin, camera in zip(positions, orientations):
        x, y, z = camera.inv().apply(points - origin).T
        pixels = np.column_stack((320 - focal * x / z, 180 + focal * y / z))
        frames.append((ids, pixels.astype(np.float32)))
    return dict(frames=frames, size=(640, 360), source=(640, 360), fps=30, cuts=[0])


def export(data, destination, *options):
    # Replace only decoding and feature detection. Run the real CLI parser,
    # reconstruction, coordinate conversion and atomic JSON writer.
    args = ["track.py", "synthetic.mov", "--out", str(destination), *options]
    with (
        patch.object(track, "collect", return_value=data),
        patch.object(sys, "argv", args),
    ):
        track.main()
    return json.loads(destination.read_text(encoding="utf-8"))


class CameraTrackerTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.output = Path(directory.name) / "tracks" / "take.json"

    def test_perspective_motion_in_anchor_coordinates(self):
        t = np.linspace(-1, 1, 41)
        centers = np.column_stack((-0.9 * t, 0.1 * t**2, -0.2 * t))
        cameras = Rotation.from_euler(
            "xyz", np.column_stack((0.03 * t, 0.08 * t, 0.04 * t**2))
        )
        data = synthetic_clip(centers, cameras)
        result = export(
            data, self.output, "--shot", "0:41:0:41:13:auto", "--smooth", "0"
        )
        shot = result["shots"][0]
        self.assertEqual(shot["stats"]["model"], "perspective")
        self.assertEqual(shot["anchor"], 13)
        samples = np.array(shot["samples"])
        self.assertEqual(samples.shape, (41, 7))
        np.testing.assert_allclose(samples[13], [0, 0, 0, 0, 0, 0, 1], atol=1e-7)

        anchor = cameras[13].inv()
        expected = anchor.apply(centers - centers[13])
        # Monocular reconstruction fixes direction but has arbitrary units.
        scale = np.linalg.norm(expected) / np.linalg.norm(samples[:, :3])
        self.assertLess(samples[-1, 0], 0)
        np.testing.assert_allclose(samples[:, :3] * scale, expected, atol=0.005)
        recovered = Rotation.from_quat(samples[:, 3:])
        error = recovered.inv() * (anchor * cameras)
        self.assertLess(np.max(np.rad2deg(error.magnitude())), 0.1)

    def test_pan_and_repeated_frames(self):
        angle = np.array([0, 1, 2, 2, 3, 4, 5, 6, 7, 7, 8, 9])
        cameras = Rotation.from_euler("y", angle[:, None], degrees=True)
        data = synthetic_clip(np.zeros((len(angle), 3)), cameras)
        result = export(
            data, self.output, "--model", "rotate", "--repeat", "6:3", "--smooth", "0"
        )
        self.assertEqual(result["frames"], len(angle))
        shot = result["shots"][0]
        self.assertEqual(shot["stats"]["model"], "orientation")
        samples = np.array(shot["samples"])
        np.testing.assert_allclose(samples[:, :3], 0, atol=1e-7)
        np.testing.assert_array_equal(samples[[3, 9]], samples[[2, 8]])
        np.testing.assert_allclose(np.linalg.norm(samples[:, 3:], axis=1), 1, atol=1e-7)
        yaw = Rotation.from_quat(samples[:, 3:]).as_rotvec(degrees=True)[:, 1]
        np.testing.assert_allclose(yaw, angle - angle[shot["anchor"]], atol=0.001)

    def test_empty_take_preserves_previous_export(self):
        self.output.parent.mkdir()
        self.output.write_bytes(b'{"previous":true}')
        empty = (np.empty(0, dtype=np.int32), np.empty((0, 2), dtype=np.float32))
        with self.assertRaises(ValueError):
            export({"frames": [empty, empty]}, self.output)
        self.assertEqual(self.output.read_bytes(), b'{"previous":true}')


if __name__ == "__main__":
    unittest.main()
