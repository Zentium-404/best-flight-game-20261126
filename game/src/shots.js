// The screenshot scenes behind ?shot=start|play|end. Each one stages the real world and flies
// it forward with a deterministic autopilot, so the frame is what a short sortie really looks
// like and the same seed always gives the same frame.
//
//   start — the flight line: the plane cruising toward the first ring, panel over it
//   play  — mid-sortie: rings behind and ahead, plane settled in the cruise
//   end   — the debrief frame, after the sortie has resolved into a crash or a landing
import { STEP } from './config.js';
import { EVENT_CRASH, EVENT_LANDED } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const PLAY_SECONDS = 22;   // the plane gets two rings in before the shot is taken
const END_SECONDS = 150;   // long enough for the sortie to resolve either way

/**
 * The autopilot that flies the shot: steer at the next ring, climb early for the highest
 * ground in the corridor ahead, hold a cruise speed. No pilot skill here — just a camera
 * operator that keeps the aircraft in the air long enough to photograph.
 */
function autopilot(world) {
  const plane = world.plane;
  // Landing sorties steer at the runway threshold, not a ring.
  const aim = world.landingTarget ? world.landingTarget() : null;
  const nextRing = aim ? null : world.rings.find((ring) => !ring.passed);
  let roll = 0;
  if (aim) {
    const bearing = Math.atan2(aim.z - plane.z, aim.x - plane.x);
    let err = bearing - plane.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    roll = Math.max(-0.4, Math.min(0.4, err * 1.5));
    // On final: shed speed so the flare can catch the ground.
    const distance = Math.hypot(aim.x - plane.x, aim.z - plane.z);
    const throttle = distance < 1800 ? Math.max(0, (distance - 700) / 1100) : 0.6;
    const altitudeError = (aim.y + 30) - plane.y;
    const pitch = Math.max(-0.12, Math.min(0.1, altitudeError * 0.002));
    return { throttle, pitch, roll, rudder: 0 };
  }
  if (nextRing) {
    const bearing = Math.atan2(nextRing.z - plane.z, nextRing.x - plane.x);
    let err = bearing - plane.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    roll = Math.max(-0.45, Math.min(0.45, err * 1.7));
  }
  // Look up the corridor: the ground ahead plus a margin, easing down with distance so the
  // climb is planned rather than a last-second pull.
  let guard = plane.y;
  for (const distance of [400, 900, 1600, 2600, 4000]) {
    const wx = plane.x + Math.cos(plane.heading) * distance;
    const wz = plane.z + Math.sin(plane.heading) * distance;
    guard = Math.max(guard, world.heightAt(wx, wz) + 300 - distance * 0.035);
  }
  const target = nextRing && Math.hypot(nextRing.x - plane.x, nextRing.z - plane.z) < 2500
    ? Math.max(nextRing.y, guard * 0.3 + nextRing.y * 0.7)
    : guard;
  const altitudeError = target - plane.y;
  // Deadband + proportional: near the target altitude the stick centres, and the command
  // scales down at low airspeed so climbing never outruns the energy the plane has.
  const nearTarget = Math.abs(altitudeError) < 30 ? 0 : altitudeError;
  const climbCommand = (nearTarget * 0.004 + 0.025) * Math.min(1, Math.max(0, (plane.speed - 42) / 28));
  const pitch = Math.max(-0.14, Math.min(0.22, climbCommand));
  const cruise = 70;
  return {
    throttle: plane.speed < cruise ? 1 : 0,
    pitch,
    roll,
    rudder: 0,
  };
}

/**
 * Set `world` to the named scene (start, play or end; anything else is start) and return the
 * screen to draw over it and the mission id to brief.
 */
export function stageShot(name, world) {
  // The end frame stages the landing sortie: it resolves into a debrief reliably,
  // where a long ring run may still be in the air when the shot is taken.
  const mission = name === 'play' ? 'rings' : 'land';
  world.reset(mission);
  if (name === 'start') {
    // A short cruise into the first ring gives the title panel something alive behind it.
    for (let index = 0; index < Math.round(6 / STEP); index += 1) world.step(STEP, autopilot(world), 150);
    return { screen: SCREEN_TITLE, mission };
  }
  const seconds = name === 'end' ? 45 : PLAY_SECONDS;
  if (name === 'end') {
    // Stage a 2.5 km straight-in final: lined up with the runway, slow, 90 m over
    // the terrain, so the autopilot's flare and touchdown resolve inside the window.
    const plane = world.plane;
    plane.x = -1500;
    plane.z = 0;
    plane.y = world.heightAt(-2600, 0) + 90;
    plane.heading = 0;
    plane.speed = 55;
    plane.throttle = 0.45;
  }
  for (let index = 0, count = Math.round(seconds / STEP); index < count; index += 1) {
    const events = world.step(STEP, autopilot(world), 150);
    if (events & (EVENT_CRASH | EVENT_LANDED)) break;
  }
  const over = !world.plane.alive || world.plane.landed;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, mission };
}
