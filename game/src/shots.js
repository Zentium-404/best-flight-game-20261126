// The screenshot scenes behind ?shot=start|play|end. Every scene stages the real world and
// lets a deterministic autopilot fly it forward for a fixed number of steps, so a shot is
// what a genuine sortie looks like and the same seed always produces the same frame.
//
//   start — the flight line: a short cruise toward the first ring, title panel on top
//   play  — mid-sortie: rings behind and ahead, aircraft settled in the cruise
//   end   — the debrief frame, once the sortie has resolved into a crash or a touchdown
import { STEP } from './config.js';
import { EVENT_CRASH, EVENT_LANDED } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const PLAY_SECONDS = 22;   // two rings in before the shutter clicks
const END_SECONDS = 45;    // enough for the staged final to flare and resolve

/** Wrap a heading error into -PI..PI so steering commands take the short way round. */
function bearingError(target, current) {
  let err = Math.atan2(target.z - current.z, target.x - current.x) - current.heading;
  while (err > Math.PI) err -= Math.PI * 2;
  while (err < -Math.PI) err += Math.PI * 2;
  return err;
}

/**
 * The autopilot flying the shot — no pilot heroics, just a camera operator keeping the
 * aircraft alive long enough to photograph. Landing sorties steer at the runway threshold;
 * everything else chases the next unpassed ring while planning climbs against the terrain
 * corridor ahead, never asking for more climb than the airspeed can pay for.
 */
function autopilot(world) {
  const plane = world.plane;
  // Only landing sorties have a runway to aim at; the rings world keeps its target null so
  // the ring-chase branch of the autopilot takes over.
  const aim = world.state.mission === 'land' && world.landingTarget ? world.landingTarget() : null;
  const nextRing = aim ? null : world.rings.find((ring) => !ring.passed);

  if (aim) {
    // Steer at the threshold; on final, shed speed so the flare can catch the ground.
    const distance = Math.hypot(aim.x - plane.x, aim.z - plane.z);
    const onFinal = plane.x > aim.x - 900;
    // On final, hold the strip heading (0 = down the runway) with a gentle lateral trim;
    // chasing the bearing flips through ±PI the moment the plane draws level with the aim.
    const roll = onFinal
      ? Math.max(-0.28, Math.min(0.28, -plane.heading * 0.5 - plane.z * 0.004))
      : Math.max(-0.4, Math.min(0.4, bearingError(aim, plane) * 1.5));
    // The throttle control is an AXIS: hold +0.4 to climb toward cruise power, drive it
    // negative to cut the engine for the descent, and the wheels brake once it's idle.
    const throttle = plane.x > 150 ? -0.7 : 0.4;
    const pitch = plane.x < 150
      ? Math.max(-0.1, Math.min(0.05, (world.heightAt(plane.x, 0) + 45 - plane.y) * 0.004))
      : -0.09;
    return { throttle, pitch, roll, rudder: 0 };
  }

  let roll = 0;
  if (nextRing) {
    roll = Math.max(-0.45, Math.min(0.45, bearingError(nextRing, plane) * 1.7));
  }

  // Read the corridor ahead: ground level plus a margin, easing down with distance so a
  // needed climb is planned kilometres out rather than yanked at the last second.
  let guard = plane.y;
  for (const distance of [400, 900, 1600, 2600, 4000]) {
    const wx = plane.x + Math.cos(plane.heading) * distance;
    const wz = plane.z + Math.sin(plane.heading) * distance;
    guard = Math.max(guard, world.heightAt(wx, wz) + 300 - distance * 0.035);
  }
  // Close to a ring, blend the guard with the ring's own altitude: threading it beats
  // topping out over it.
  const ringDistance = nextRing ? Math.hypot(nextRing.x - plane.x, nextRing.z - plane.z) : Infinity;
  const target = ringDistance < 2500
    ? Math.max(nextRing.y, guard * 0.3 + nextRing.y * 0.7)
    : guard;

  // Deadband + proportional altitude hold, scaled by the energy the plane actually has:
  // near the target altitude the stick centres, and slow flight commands less climb.
  const altitudeError = target - plane.y;
  const nearTarget = Math.abs(altitudeError) < 30 ? 0 : altitudeError;
  const energy = Math.min(1, Math.max(0, (plane.speed - 42) / 28));
  const climbCommand = (nearTarget * 0.004 + 0.025) * energy;
  const pitch = Math.max(-0.14, Math.min(0.22, climbCommand));

  return {
    throttle: plane.speed < 70 ? 1 : 0,
    pitch,
    roll,
    rudder: 0,
  };
}

/**
 * Set `world` to the named scene (start, play or end; anything else counts as start) and
 * return the screen to draw over it plus the mission id to brief.
 */
export function stageShot(name, world) {
  // The end frame stages the landing sortie — it resolves into a debrief reliably, where a
  // long ring run could still be airborne when the shutter fires.
  const mission = name === 'play' ? 'rings' : 'land';
  world.reset(mission);

  if (name === 'start') {
    // A short cruise into the first ring gives the title panel something alive behind it.
    for (let index = 0; index < Math.round(6 / STEP); index += 1) world.step(STEP, autopilot(world), 150);
    return { screen: SCREEN_TITLE, mission };
  }

  if (name === 'end') {
    // Stage a 2.5 km straight-in final: lined up with the strip, slow, 90 m over the terrain,
    // so the autopilot's flare and touchdown resolve inside the window.
    const plane = world.plane;
    plane.x = -1500;
    plane.z = 0;
    plane.y = world.heightAt(-2600, 0) + 90;
    plane.heading = 0;
    plane.speed = 55;
    plane.throttle = 0.45;
  }

  const seconds = name === 'end' ? END_SECONDS : PLAY_SECONDS;
  for (let index = 0, count = Math.round(seconds / STEP); index < count; index += 1) {
    const events = world.step(STEP, autopilot(world), 150);
    if (events & (EVENT_CRASH | EVENT_LANDED)) break;
  }
  const over = !world.plane.alive || world.plane.landed;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, mission };
}
