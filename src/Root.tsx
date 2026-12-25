import {Composition} from 'remotion';
import {Dunes, environment, type Settings} from './Dunes';
import flight from './tracks/flight.json';
import imported from './tracks/imported.json';

const defaults: Settings = {
  sunElevation: 23.4,
  haze: 1,
  relief: 1,
  windRipples: 1,
  cameraHeight: 60,
  cameraX: 0,
  cameraAdvance: 0,
  pitch: 12.83,
  verticalFov: 38,
  travelScale: 1,
  motionAmount: 1,
};
const [sourceWidth, sourceHeight] = imported.sourceSize;
const fit = Math.min(1920 / sourceWidth, 1920 / sourceHeight, 1);
const even = (length: number) =>
  2 * Math.max(1, Math.round((length * fit) / 2));
const [inPoint, outPoint] = flight.shots[0].observed;
const scene = {
  component: Dunes,
  width: 1920,
  height: 1080,
  schema: environment,
  defaultProps: defaults,
};
export const Root = () => (
  <>
    <Composition
      {...scene}
      id="Dunes"
      fps={flight.fps}
      durationInFrames={outPoint - inPoint}
    />
    <Composition
      {...scene}
      id="FullTrack"
      fps={flight.fps}
      durationInFrames={flight.frames}
    />
    <Composition
      {...scene}
      id="Imported"
      fps={imported.fps}
      durationInFrames={imported.frames}
      width={even(sourceWidth)}
      height={even(sourceHeight)}
      defaultProps={{...defaults, verticalFov: imported.verticalFov}}
    />
    <Composition {...scene} id="Still" fps={24} durationInFrames={240} />
  </>
);
