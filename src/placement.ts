import {Euler, MathUtils, Quaternion, Vector3} from 'three';
import type {Mount, Shot} from './camera';

// Scene-specific staging stays separate from the recovered lens motion.
// The first anchor is the wide establishing frame at 4.0 seconds.
export function duneMount(
  index: number,
  shot: Shot,
  reference: boolean,
  view: {
    cameraX: number;
    cameraHeight: number;
    cameraAdvance: number;
    pitch: number;
    verticalFov: number;
    travelScale: number;
  },
): Mount {
  const x = view.cameraX,
    y = view.cameraHeight,
    d = view.cameraAdvance;
  const position = new Vector3(x, y, -d);
  let pitch = view.pitch;
  let scale = shot.stats.model === 'lateral' ? y : 536;
  if (reference && index === 1) {
    position.set(84 + x, 25 + (y - 60) * 0.5, -(133 + d));
    pitch -= 6.9;
    scale = 129;
  } else if (reference && index === 2) {
    position.set(12 + x, 9 + (y - 60) * 0.21, -(141 + d));
    pitch -= 8.9;
    scale = 6.5;
  } else if (!reference) {
    // Keep ordinary imports in the playable portion of this set. The JSON
    // always keeps its full motion and can drive an unrestricted scene.
    let lateral = 0,
      vertical = 0,
      longitudinal = 0;
    for (const point of shot.samples) {
      lateral = Math.max(lateral, Math.abs(point[0]));
      vertical = Math.max(vertical, Math.abs(point[1]));
      longitudinal = Math.max(longitudinal, Math.abs(point[2]));
    }
    scale = Math.min(scale, 207 / lateral, 25 / vertical, 39 / longitudinal);
  }
  return {
    position,
    orientation: new Quaternion().setFromEuler(
      new Euler(-MathUtils.degToRad(pitch), 0, 0, 'YXZ'),
    ),
    metersPerUnit: scale * view.travelScale,
    lens: view.verticalFov,
  };
}
