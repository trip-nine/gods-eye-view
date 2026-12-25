/**
 * Moving the church map's camera: fly to a place clear of the panels, and
 * turn, tilt, pan and zoom around what is in the middle of the screen. It
 * works through the renderer's camera, so it is the same on Google 3D, the
 * satellite and the street map.
 */
import { fromDegrees, toLonLatH } from '../geo/ellipsoid.js';
import { clamp, toDegrees, toRadians } from '../geo/vector.js';
import { pointAt } from '../layers/churches/regions.js';
import { canvasOf, findCamera, findFrame } from '../render/rendererOf.js';
import {
  OBLIQUE_PITCH,
  STRAIGHT_DOWN_PITCH,
  createCameraOrientationAnimator,
  readCameraTargetFrame,
  setCameraTargetFrame,
} from '../ui/cameraOrientationControls.js';

/** The tilt can go from straight down to just above the horizon. */
const PITCH_LIMITS = [toRadians(-89.5), toRadians(-6)];
const RANGE_LIMITS = [120, 24e6];
/** Per second while a control is held. */
const TURN = toRadians(42);
const TILT = toRadians(28);
const PAN = 0.55;
const ZOOM = 1.15;
/** A tap moves this long, so one press is always seen. */
const TAP_MS = 320;
const MAX_FLIGHT_RANGE = 11e6;

/** @typedef {'turnLeft'|'turnRight'|'tiltUp'|'tiltDown'|'north'|'south'|'east'|'west'|'zoomIn'|'zoomOut'} Move */

/** One step of a move on an orbit frame: `{target, range, heading, pitch}`. */
export function stepFrame(frame, move, seconds) {
  const next = { ...frame };
  if (move === 'turnLeft') next.heading -= TURN * seconds;
  if (move === 'turnRight') next.heading += TURN * seconds;
  if (move === 'tiltUp' || move === 'tiltDown')
    next.pitch = clamp(
      frame.pitch + (move === 'tiltUp' ? TILT : -TILT) * seconds,
      ...PITCH_LIMITS,
    );
  if (move === 'zoomIn' || move === 'zoomOut')
    next.range = clamp(
      frame.range * Math.exp((move === 'zoomIn' ? -ZOOM : ZOOM) * seconds),
      ...RANGE_LIMITS,
    );
  const side = { north: 0, east: 90, south: 180, west: 270 }[move];
  if (side !== undefined) {
    const at = toLonLatH(frame.target);
    const km = Math.min(frame.range * PAN * seconds, 2.5e6 * seconds) / 1000;
    const [lon, lat] = pointAt(
      at.lon,
      clamp(at.lat, -85, 85),
      toDegrees(frame.heading) + side,
      km,
    );
    next.target = fromDegrees(lon, clamp(lat, -85, 85), at.height);
  }
  return next;
}

export function createMapView(viewer) {
  const animator = createCameraOrientationAnimator(viewer);
  const held = new Map();
  let frame = null;
  let off = null;
  let last = 0;

  function stop() {
    off?.();
    off = null;
    frame = null;
  }
  function tick() {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const [move, until] of held)
      if (until !== null && now >= until) held.delete(move);
    if (!held.size || !frame) return stop();
    for (const move of held.keys()) frame = stepFrame(frame, move, seconds);
    if (!setCameraTargetFrame(viewer, frame)) return stop();
    findFrame(viewer)?.requestRender('church-map-move');
  }

  return {
    /** Move until `release(move)`; at least one visible step either way. */
    press(move) {
      animator.cancel?.();
      findCamera(viewer)?.cancelFlight();
      frame ??= readCameraTargetFrame(viewer);
      if (!frame) return;
      held.set(move, null);
      if (off) return;
      last = performance.now();
      off = findFrame(viewer)?.on('preUpdate', tick) ?? null;
      findFrame(viewer)?.requestRender('church-map-move');
      held.started = last;
    },
    release(move) {
      if (!held.has(move)) return;
      held.set(move, Math.max(performance.now(), (held.started ?? 0) + TAP_MS));
    },
    /** Whether the map is seen at an angle. */
    tilted() {
      const now = readCameraTargetFrame(viewer);
      return Boolean(now) && now.pitch > toRadians(-60);
    },
    toggleTilt() {
      const now = readCameraTargetFrame(viewer);
      if (!now) return;
      animator.animate(now, {
        heading: now.heading,
        pitch: now.pitch > toRadians(-60) ? STRAIGHT_DOWN_PITCH : OBLIQUE_PITCH,
      });
    },
    northUp() {
      const now = readCameraTargetFrame(viewer);
      if (now) animator.animate(now, { heading: 0, pitch: now.pitch });
    },
    heading: () => toDegrees(findCamera(viewer)?.pose()?.heading ?? 0),
    height: () => findCamera(viewer)?.pose()?.height ?? 1e7,
    onMove: (listener) => findCamera(viewer)?.on('changed', listener),

    /**
     * Fly so a place fits between the panels, keeping the tilt and turn.
     * @param {{lon: number, lat: number, wideKm: number, highKm: number}} place
     *   its middle, and how far it reaches to each side and up and down
     * @param {{left?: number, right?: number, top?: number, bottom?: number}} clear
     *   pixels the panels cover on each side
     */
    flyTo(place, clear = {}, durationS = 2.2) {
      const camera = findCamera(viewer);
      const canvas = canvasOf(viewer);
      const pose = camera?.pose();
      if (!pose || !canvas) return;
      stop();
      held.clear();
      const { left = 0, right = 0, top = 0, bottom = 0 } = clear;
      const wide = Math.max(1, canvas.clientWidth);
      const high = Math.max(1, canvas.clientHeight);
      const tan = Math.tan(pose.fovy / 2);
      const now = readCameraTargetFrame(viewer);
      const tilted = now && now.pitch > toRadians(-60);
      const heading = tilted ? now.heading : 0;
      // Seen at an angle, either side may point any way.
      const reach = Math.max(place.wideKm, place.highKm);
      const range = clamp(
        1080 *
          Math.max(
            (tilted ? reach : place.highKm) /
              Math.max(0.05, tan * ((high - top - bottom) / high)),
            (tilted ? reach : place.wideKm) /
              Math.max(
                0.05,
                tan * pose.aspectRatio * ((wide - left - right) / wide),
              ),
          ),
        2500,
        MAX_FLIGHT_RANGE,
      );
      // Aim beside the place, so it lands in the middle of what is free.
      const kmPerPixel = (2 * range * tan) / high / 1000;
      const most = 1800;
      const x = clamp(((left - right) / 2) * kmPerPixel, -most, most);
      const y = clamp(((top - bottom) / 2) * kmPerPixel, -most, most);
      let aim = pointAt(place.lon, place.lat, toDegrees(heading) + 270, x);
      aim = pointAt(aim[0], aim[1], toDegrees(heading), y);
      camera.flyToBounds(
        { center: fromDegrees(aim[0], aim[1], 0), radius: 1 },
        {
          offset: {
            heading,
            pitch: tilted ? now.pitch : STRAIGHT_DOWN_PITCH,
            range,
          },
          durationS,
        },
      );
    },
    flyToGlobe({ lon = -40, lat = 14 } = {}) {
      stop();
      held.clear();
      findCamera(viewer)?.flyTo(
        { lon, lat, height: 17e6 },
        { durationS: 2.2, endFrame: 'world' },
      );
    },
    destroy: stop,
  };
}
