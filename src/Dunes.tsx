import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {
  AbsoluteFill,
  interpolate,
  staticFile,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from 'remotion';
import {PerspectiveCamera} from 'three';
import {applyPose, poseAt, type Track} from './camera';
import {duneMount} from './placement';
import flight from './tracks/flight.json';
import imported from './tracks/imported.json';
import {z} from 'zod';
import {createLandscape} from './geometry';
import {skyFragment, skyVertex, sandFragment, sandVertex} from './shaders';

export const environment = z.object({
  sunElevation: z.number().min(12).max(43).step(0.1),
  haze: z.number().min(0.4).max(2.5).step(0.01),
  relief: z.number().min(0.65).max(1.35).step(0.01),
  windRipples: z.number().min(0).max(3).step(0.05),
  cameraHeight: z.number().min(56).max(80).step(0.1),
  cameraX: z.number().min(-12).max(12).step(0.1),
  cameraAdvance: z.number().min(-3).max(30).step(0.1),
  pitch: z.number().min(9).max(16).step(0.01),
  verticalFov: z.number().min(6).max(164).step(0.1),
  travelScale: z.number().min(0).max(1.2).step(0.01),
  motionAmount: z.number().min(0).max(1).step(0.01),
});
export type Settings = z.infer<typeof environment>;
type Terrain = ReturnType<typeof createLandscape>;

function useLandscape(isMoving: boolean) {
  const {delayRender, continueRender, cancelRender} = useDelayRender();
  const [handle] = useState(() => delayRender('Loading the dune field'));
  const [land, setLand] = useState<Terrain>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(staticFile(isMoving ? 'flight.bin' : 'sand.bin'), {
      signal: controller.signal,
    })
      .then((response) => {
        if (
          !response.ok ||
          response.headers.get('content-type')?.includes('text/html')
        )
          throw Error(
            'Missing terrain. Run npm run terrain and npm run terrain:flight.',
          );
        return response.arrayBuffer();
      })
      .then((bytes) => {
        if (!controller.signal.aborted)
          setLand(createLandscape(bytes, isMoving ? 260 : 0));
      })
      .catch((error) => {
        if (!controller.signal.aborted) cancelRender(error);
      });
    return () => controller.abort();
  }, [cancelRender, isMoving]);
  useLayoutEffect(() => {
    if (land) continueRender(handle);
    return () => {
      land?.geometry.dispose();
      land?.map.dispose();
    };
  }, [land, continueRender, handle]);
  return land;
}

const lensSetup = {near: 0.25, far: 4000, fov: 38};
const defaultImport = JSON.stringify(imported) === JSON.stringify(flight);
function CameraRig({pose}: {pose: ReturnType<typeof poseAt>}) {
  const {camera, invalidate} = useThree();
  useLayoutEffect(() => {
    applyPose(camera as PerspectiveCamera, pose);
    invalidate();
  }, [camera, invalidate, pose]);
  return null;
}

export const Dunes = (settings: Settings) => {
  const {sunElevation, haze, relief, windRipples, motionAmount} = settings;
  const {width, height, id} = useVideoConfig();
  const still = id === 'Still';
  const standalone = id === 'Dunes';
  const clip: Track = id === 'Imported' ? imported : flight;
  const reference = id !== 'Imported' || defaultImport;
  const sourceFrame =
    useCurrentFrame() + (standalone ? flight.shots[0].observed[0] : 0);
  const land = useLandscape(!still);
  const mounts = useMemo(
    () => clip.shots.map((s, i) => duneMount(i, s, reference, settings)),
    [
      clip,
      reference,
      settings.cameraHeight,
      settings.cameraX,
      settings.cameraAdvance,
      settings.pitch,
      settings.verticalFov,
      settings.travelScale,
    ],
  );
  const uniforms = useMemo(
    () => ({
      uField: {value: land?.map},
      uSun: {value: land?.sun},
      uSunSlope: {value: Math.tan((sunElevation * Math.PI) / 180)},
      uHaze: {value: haze},
      uRelief: {value: relief},
      uRipples: {value: windRipples},
    }),
    [land, sunElevation, haze, relief, windRipples],
  );
  if (!land) return null;
  const fade =
    id === 'FullTrack'
      ? interpolate(sourceFrame, [30, 67], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  return (
    <AbsoluteFill style={{backgroundColor: 'black'}}>
      <AbsoluteFill style={{opacity: fade}}>
        {clip.shots.map((shot, i) => {
          if ((still || standalone) && i !== 0) return null;
          if (!still && (sourceFrame < shot.start || sourceFrame >= shot.end))
            return null;
          const previous = clip.shots[i - 1];
          const opacity =
            previous && sourceFrame < previous.end
              ? (sourceFrame - shot.start) /
                Math.max(1, previous.end - shot.start - 1)
              : 1;
          const pose = poseAt(
            shot,
            still ? shot.anchor : sourceFrame,
            mounts[i],
            motionAmount,
          );
          return (
            <AbsoluteFill key={i} style={{opacity}}>
              <ThreeCanvas
                width={width}
                height={height}
                dpr={1}
                frameloop="demand"
                gl={{
                  alpha: false,
                  antialias: true,
                  preserveDrawingBuffer: true,
                }}
                camera={lensSetup}
              >
                <CameraRig pose={pose} />
                <mesh frustumCulled={false} renderOrder={-1}>
                  <planeGeometry args={[2, 2]} />
                  <shaderMaterial
                    vertexShader={skyVertex}
                    fragmentShader={skyFragment}
                    depthWrite={false}
                    depthTest={false}
                  />
                </mesh>
                <mesh geometry={land.geometry} frustumCulled={false}>
                  <shaderMaterial
                    vertexShader={sandVertex}
                    fragmentShader={sandFragment}
                    uniforms={uniforms}
                  />
                </mesh>
              </ThreeCanvas>
            </AbsoluteFill>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
