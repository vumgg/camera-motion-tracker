# A camera for your next scene

If someone hands you a clip and asks for its camera movement, start here. The Python tracker and the Three.js player work independently.

## Extract a take

1. Choose the local video the user supplied. Use a new output name such as `out/take-01.camera.json` to preserve earlier takes.
2. Run the command below from the project root, replacing the input path.
3. Read the JSON summary before deciding how to stage the move.

```sh
uv run --no-project --python 3.12 --with-requirements scripts/requirements.txt python scripts/track.py "clip.mp4" --out out/take-01.camera.json
```

## Read the track

- Each shot spans `[start, end)` in **source frames**. Ranges may overlap at dissolves. `observed` marks the interval used for the solve.
- For source frame `f`, read `samples[f - start]`. Sample order is `x y z qx qy qz qw`. The local camera looks down negative Z. Positive X is right, positive Y is up.
- Use `stats.model` to distinguish perspective, orientation-only, lateral and windowed solves. The perspective fit reports pixels at `trackingSize`. A small error does not establish absolute camera height or travel distance.
- Check that sample count equals `end - start`, rotations have unit length and the anchor is the identity pose. Interrupted or low-detail clips may need shorter shot ranges.

## Replay

Use the example in [CAMERA.md](CAMERA.md) with [src/camera.ts](src/camera.ts). Assign a fixed mount at the anchor of each shot. Pass the source time in seconds. Choose the distance scale for the new set and explain any lens or scale assumptions to the person directing the shot.

For the demo, use `npm run track -- "clip.mp4"` to replace the local preview, then open **Imported** in Remotion Studio. The camera moves through real geometry. If a move reveals an edge, extend the set or reduce travel in the preview. Keep the recovered JSON intact.

## Test

The Python tests exercise positions, rotations, anchor coordinates, repeated frames and preservation of an existing export on failure. The README lists the commands. Keep personal recordings, local imports and generated terrain outside commits. The reference path in `src/tracks/flight.json` is the only example track tracked by Git.
