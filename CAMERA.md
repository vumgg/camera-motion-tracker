# Camera motion transfer

Use **Track video.cmd** in the project folder to choose a local video on Windows. For a first test, use a short continuous take. Hold the lens setting fixed and keep detail visible at several distances. A wall across the street and a railing near the lens give the tracker more information about travel than a featureless sky does.

The [Imported preview](http://localhost:3000/Imported) uses the latest import on the dunes. If Studio is closed, run `npm run dev` in this directory. The preview follows the source aspect ratio and nominal frame rate, with a maximum long side of 1920 pixels. The live set limits translation scale for coverage. The saved track retains the original relative camera transforms.

## Save a take

Run from this directory. The first command replaces the current Imported preview. The second writes a standalone take to the chosen location.

```powershell
npm run track -- "D:\Footage\walk.mov"
npm run track -- "D:\Footage\walk.mov" --vfov 48 --smooth 0.4 --out "D:\Footage\walk-camera.json"
```

You can also run the Python tracker directly with Python 3.12 and the packages in `scripts/requirements.txt`.

```powershell
python scripts/track.py "D:\Footage\walk.mov" --out "walk.json"
```

| Option | Use |
| --- | --- |
| `--vfov 38` | Assumed **vertical** field of view in degrees, after cropping or stabilization. Use the real value if known. |
| `--smooth 0.68` | Gaussian width in unique frames. Use 0 for unfiltered motion or 1–2 for a smoother take. |
| `--size 960` | Resolution of the tracking image's long side. Increase it for fine detail. |
| `--model auto` | Attempts perspective reconstruction. Falls back to rotation when there is too little parallax. |
| `--model rotate` | Use only relative orientation for tripod pans, tilts or very distant scenes. |
| `--model lateral --horizon 0.4` | Fits a constant lateral glide and pan above a level surface. Horizon is measured from the top as a fraction of frame height. |
| `--repeat 6:3` | Use only for a known cadence where frames 3, 9, 15 and so on repeat their predecessor. |
| `--shot START:STOP:IN:OUT:ANCHOR:MODEL` | Override automatic cuts. Number frames from zero. STOP and OUT are exclusive. IN through OUT define dependable tracking frames. ANCHOR is the identity pose. Repeat this flag for multiple shots. |

Use `--shot 0:90 --shot 90:180` to divide a 180-frame clip at frame 90. The extended form can overlap shots for a dissolve. The tracker extrapolates the nearest observed velocity into explicitly marked transition handles. Motion under a fully black frame cannot be measured.

## Use any Three.js scene

Copy `src/camera.ts` and a camera JSON file into your project. The adapter needs only Three.js. For each shot, place your camera at the desired view for its anchor frame. Save that mount once. The adapter evaluates the relative pose independently for each render.

```ts
import * as THREE from 'three';
import {sampleCamera} from './camera';
import track from './flight.json';

const camera = new THREE.PerspectiveCamera(track.verticalFov, 16/9, 0.1, 4000);
const mount = {
  position: new THREE.Vector3(0, 60, 0),
  orientation: new THREE.Quaternion().setFromEuler(
    new THREE.Euler(-12.83 * Math.PI/180, 0, 0, 'YXZ')),
  metersPerUnit: 536,
  lens: track.verticalFov,
};

// Call before rendering each frame. Use useCurrentFrame() / fps in Remotion.
function update(seconds: number) {
  sampleCamera(camera, track, seconds, 0, mount);
}
```

The example uses the first shot and its original time base. For a standalone shot starting at its first observed frame, add `track.shots[0].observed[0] / track.fps` to your playback time. Use the camera's actual output aspect ratio in your own scene. For a cut, switch shot indices and mounts. For a dissolve, render both poses and blend the outputs, as in `src/Dunes.tsx`.

Each shot stores samples from `start` through `end - 1`. Each sample is `[x,y,z,qx,qy,qz,qw]` in the local axes of the anchor camera. Right is +X, up is +Y and forward is −Z. The final four values form a unit quaternion. The track includes no image frames, scene objects or sound.

## What is measured

OpenCV follows corners between frames, verifies them in reverse and rejects inconsistent correspondences. The perspective solver estimates an initial camera pair, triangulates landmarks, adds cameras with robust pose fitting, then jointly refines camera poses and scene points through sparse bundle adjustment. It refines the pose on each frame before exporting the camera alone. Long takes use overlapping solve windows. Quality statistics are stored per shot.

One camera cannot determine absolute scale from a recording alone. The perspective solver uses a typical reconstructed feature depth as one unit. The lateral model uses camera height. Choose `metersPerUnit` for the destination scene. A different lens, depth layout or framing changes how a matching move looks. Digital zoom, rolling shutter, heavy stabilization, moving crowds and dissolves can reduce accuracy. The tracker uses the decoded nominal frame rate. For variable-rate media with visible timing drift, use a constant-frame-rate export.

## Supplied flight

The 417-frame reference uses a 38° lens estimate and a source cadence of 25 unique frames per second inside 30 fps. The dunes were staged at source frame 120, then the camera travel was scaled to line up the main dune at other times. The first two shots have perspective solves. The last shot is very short, so its translation and pan use the lateral model.

| Shot | Measured source frames | Result |
| --- | --- | --- |
| Wide flight | 38–267 | 230 poses, 265 median inliers, 0.75 px median reprojection error |
| Lower flight | 278–382 | 105 poses, 383 median inliers, 0.65 px median reprojection error |
| Low pass | 400–416 | 672 ground matches, 0.39 px median horizontal step error |

The errors describe feature fits at 960 × 540. They do not measure the real aircraft's absolute position or differences between two landscapes.

The example used these settings. The original video stays private. For another clip, change the frame ranges and cadence to match your footage.

```powershell
npm run track -- "aerial.mp4" --vfov 38 --smooth 0.6 --repeat 6:3 --shot 0:281:38:268:120:auto --shot 250:407:278:383:310:auto --shot 376:417:400:417:407:lateral
```
