import {MathUtils, PerspectiveCamera, Quaternion, Vector3} from 'three';

// Standalone adapter. No Remotion, DOM, filesystem or environment dependencies.
export type Shot = {
  start: number;
  end: number;
  anchor: number;
  stats: {model: string};
  samples: number[][];
};
export type Track = {
  fps: number;
  frames: number;
  verticalFov: number;
  shots: Shot[];
};
export type Mount = {
  position: Vector3;
  orientation: Quaternion;
  metersPerUnit: number;
  lens: number;
};

// Camera samples are expressed in the shot anchor's unrotated local axes.
// Absolute evaluation makes seeks and offline renders identical to playback.
export function poseAt(shot: Shot, frame: number, mount: Mount, amount = 1) {
  const t = MathUtils.clamp(frame - shot.start, 0, shot.samples.length - 1);
  const lo = Math.floor(t);
  const a = shot.samples[lo],
    b = shot.samples[Math.min(lo + 1, shot.samples.length - 1)];
  const p = new Vector3().fromArray(a).lerp(new Vector3().fromArray(b), t - lo);
  const q = new Quaternion()
    .fromArray(a, 3)
    .slerp(new Quaternion().fromArray(b, 3), t - lo);
  p.multiplyScalar(mount.metersPerUnit * amount).applyQuaternion(
    mount.orientation,
  );
  return {
    position: p.add(mount.position),
    orientation: new Quaternion()
      .slerp(q, amount)
      .premultiply(mount.orientation)
      .normalize(),
    lens: mount.lens,
  };
}

export function applyPose(
  camera: PerspectiveCamera,
  pose: ReturnType<typeof poseAt>,
) {
  camera.position.copy(pose.position);
  camera.quaternion.copy(pose.orientation);
  if (camera.fov !== pose.lens) {
    camera.fov = pose.lens;
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld(true);
}

// Use with any Three.js PerspectiveCamera and an unmodified track.json.
// Pass a fixed mount. Sample overlapping shots separately for a dissolve.
export function sampleCamera(
  camera: PerspectiveCamera,
  track: Track,
  seconds: number,
  shotIndex: number,
  mount: Mount,
) {
  applyPose(camera, poseAt(track.shots[shotIndex], seconds * track.fps, mount));
}
