# Camera Motion Tracker

**Give a virtual camera the movement of a real shot.** Feed the tracker a local video. It returns a sequence of positions and rotations that you can replay in a different 3D scene.

![A tracked aerial camera move replayed over procedural dunes](docs/flight.gif)

*An aerial pass rendered in Three.js. The dunes are procedural. The camera path comes from tracking a video.*

🎄 A Christmas gift for a language model that has never flown in a helicopter. Start with [AGENTS.md](AGENTS.md) and take the camera for a spin.

## Extract a camera path

With [uv](https://docs.astral.sh/uv/) installed, run this from the repository root.

```sh
uv run --no-project --python 3.12 --with-requirements scripts/requirements.txt python scripts/track.py "walk.mov" --out walk.camera.json
```

The first run downloads the Python dependencies. The tracker decodes your video locally. The output contains camera samples, timing and fit statistics. It contains no picture or sound.

If you already have Python 3.12, you can use an isolated environment and install `scripts/requirements.txt` with pip instead. Then run `python scripts/track.py "walk.mov" --out walk.camera.json`.

## Fly over the dunes

The optional Remotion demo uses Node.js 22 or newer. It ships with an [example track](src/tracks/flight.json), so you can try it without a video.

```sh
npm ci
npm run dev
```

The first launch builds two terrain files. Open the local address printed by Studio and choose a composition.

| Composition | Contents |
| --- | --- |
| **Dunes** | The uninterrupted aerial pass, 230 frames |
| **FullTrack** | The whole 13.9-second example with three shots and two dissolves |
| **Imported** | The most recent local import, initially the example |
| **Still** | The original fixed camera |

To try another recording, run `npm run track -- "walk.mov"` in another terminal. On Windows you can also double-click **Track video.cmd** and pick a file. The launcher needs Node.js and either uv or Python. A successful import replaces the ignored local file `src/tracks/imported.json`. Open **Imported** and use **travelScale** to fit the movement to the set.

## Bring your own scene

Copy [src/camera.ts](src/camera.ts) into a Three.js project. It only imports Three.js. Set one fixed camera mount for each shot, then evaluate it at the playback time. The [camera guide](CAMERA.md) includes a complete example, lens settings, cut and dissolve handling, and the coordinate convention.

A sample is `[x, y, z, qx, qy, qz, qw]`. Positions are relative to the anchor frame and rotations are unit quaternions. At the anchor, the sample is `[0, 0, 0, 0, 0, 0, 1]`.

## Where it works best

Record a continuous take with a fixed lens. Keep detail visible both nearby and in the distance. The difference in how quickly those details move helps separate camera travel from rotation.

OpenCV tracks corners forward and backward. The solver triangulates landmarks, estimates camera poses, and refines both with sparse bundle adjustment. When the footage lacks useful parallax, it can fall back to rotation alone. Check `shots[i].stats.model` to see which method ran.

A single video leaves real-world scale unknown. Set the vertical field of view with `--vfov` if you know it, then choose a translation scale in your scene. Zoom, strong digital stabilization, moving crowds, motion blur and cuts can confuse the solve.

## Check a change

```sh
uv run --no-project --python 3.12 --with-requirements scripts/requirements.txt python -m unittest discover -s tests -v
npm run check
```

The tests use synthetic landmarks with known camera poses. The original recording is unnecessary. For a visual check, `npm run still` renders a PNG and `npm run render` renders the full demo under `out/`.
