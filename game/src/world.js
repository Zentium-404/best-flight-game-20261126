// The world: a seeded value-noise heightfield (mountains, valleys, sea), a flattened runway,
// mission target rings, a waypoint and a few buildings — plus the flight model that moves the
// aircraft through it. step() advances one fixed step and returns event flags; no drawing here.

import { PLANE, RINGS, WORLD, MISSIONS } from './config.js';
import { createRandom } from './random.js';

export const EVENT_NONE = 0;
export const EVENT_RING = 1;
export const EVENT_CRASH = 2;
export const EVENT_LANDED = 4;
export const EVENT_WAYPOINT = 16;
export const EVENT_SCRATCH = 32;

const GRID = 96;          // heightfield sample spacing, metres

function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

/** Value noise in [0,1] at a world coordinate. */
function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, seed) {
  let value = 0, amplitude = 1, frequency = 1, total = 0;
  for (let octave = 0; octave < 4; octave += 1) {
    value += noise2(x * frequency, y * frequency, seed + octave * 101) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.1;
  }
  return value / total;
}

export function createWorld(seed) {
  const rng = createRandom((seed | 0) + 7919);

  // ---- heightfield: sampled per grid node, cached in a sparse map -----------------------
  const cache = new Map();

  /** 1 inside the soft pad around the runway, easing to 0 at its edge. The pad is wide on
   *  purpose: approaches need a clear, level corridor, and hills beside the strip read wrong.
   *  Along the strip axis it stretches past the threshold so the approach slope is the pilot's
   *  choice, not the terrain's. */
  function runwayFlatten(x, z) {
    const padX = 900, padZ = 340;
    const inX = x > WORLD.runway.x0 - padX && x < WORLD.runway.x1 + padX * 0.35;
    const inZ = Math.abs(z - WORLD.runway.z) < WORLD.runway.width / 2 + padZ;
    if (!inX || !inZ) return 0;
    const ex = Math.min((x - (WORLD.runway.x0 - padX)) / (padX * 0.55), ((WORLD.runway.x1 + padX * 0.35) - x) / (padX * 0.35), 1);
    // Full flattening out to 120 m each side, then easing to the pad edge.
    const flat = Math.abs(z - WORLD.runway.z) - WORLD.runway.width / 2;
    const ez = flat < 120 ? 1 : 1 - (flat - 120) / (padZ - 120);
    return Math.min(1, ex) * Math.max(0, ez);
  }

  function heightAt(x, z) {
    const gx = Math.round(x / GRID), gz = Math.round(z / GRID);
    const key = gx * 8192 + gz;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const u = gx * GRID * 0.00055, v = gz * GRID * 0.00055;
    const landmass = fbm(u + 0.3, v, seed);             // continent mask: part of the map is sea
    const detail = fbm(u * 3.1 + 7.7, v * 3.1, seed + 55);
    const mountainous = Math.max(0, landmass - 0.52) * 2.6;
    let h = (landmass - 0.42) * 420 + mountainous * mountainous * 260 + detail * 60 - 18;
    if (h < WORLD.seaLevel) h = WORLD.seaLevel - Math.min(28, (WORLD.seaLevel - h) * 0.5);
    const flat = runwayFlatten(gx * GRID, gz * GRID);
    if (flat > 0) h = h * (1 - flat) + 3 * flat;        // the pad sits 3 m above datum
    if (cache.size > 60000) cache.clear();
    cache.set(key, h);
    return h;
  }

  /** Bilinear interpolation of the grid, so the ground is continuous under the wheels. */
  function groundHeight(x, z) {
    const gx = x / GRID, gz = z / GRID;
    const x0 = Math.floor(gx), z0 = Math.floor(gz);
    const fx = gx - x0, fz = gz - z0;
    const h00 = heightAt(x0 * GRID, z0 * GRID);
    const h10 = heightAt((x0 + 1) * GRID, z0 * GRID);
    const h01 = heightAt(x0 * GRID, (z0 + 1) * GRID);
    const h11 = heightAt((x0 + 1) * GRID, (z0 + 1) * GRID);
    return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
  }

  function onRunway(x, z) {
    return x > WORLD.runway.x0 && x < WORLD.runway.x1 && Math.abs(z - WORLD.runway.z) < WORLD.runway.width / 2;
  }

  // ---- mission objects -----------------------------------------------------------------
  const rings = [];
  const waypoint = { x: 8200, z: 0, altitude: 80 };
  const buildings = [];

  function placeMission() {
    rings.length = 0; buildings.length = 0;
    for (let index = 0; index < RINGS.count; index += 1) {
      const x = 400 + index * RINGS.spacing + (rng() - 0.5) * 400;
      const z = (rng() - 0.5) * 2 * RINGS.offsetRange;
      const ground = groundHeight(x, z);
      const y = ground + RINGS.altitudeRange[0]
        + rng() * (RINGS.altitudeRange[1] - RINGS.altitudeRange[0]);
      rings.push({ x, y, z, passed: false });
    }
    // A small settlement beside the runway's mid-section — clear of the straight-in
    // approach corridor (planes line up from the west, so put it south of the strip).
    for (let index = 0; index < 9; index += 1) {
      const bx = WORLD.runway.x0 + 100 + rng() * (WORLD.runway.x1 - WORLD.runway.x0 - 300);
      const bz = WORLD.runway.z - 320 - rng() * 420;
      buildings.push({ x: bx, z: bz, w: 14 + rng() * 22, d: 14 + rng() * 22, h: 16 + rng() * 34 });
    }
    waypoint.x = 8200 + rng() * 1500;
    // The waypoint sits low and reachable: hunt westward for a spot whose ground is under
    // 160 m (flyable from the cruise altitude with margin) and whose run-in from the start
    // line doesn't cross a 300 m ridge. Fallback: the highest point's western slope.
    waypoint.ground = -1e9;
    for (let tries = 0; tries < 14; tries += 1) {
      const wx = 7400 + rng() * 2400;
      const wz = (rng() - 0.5) * 4000;
      let blocked = false;
      for (let s = 0.15; s <= 1; s += 0.15) {
        const mx = plane.x + (wx - plane.x) * s;
        const mz = plane.z + (wz - plane.z) * s;
        if (groundHeight(mx, mz) > 330) { blocked = true; break; }
      }
      if (!blocked && groundHeight(wx, wz) < 160) {
        waypoint.x = wx; waypoint.z = wz;
        waypoint.ground = groundHeight(wx, wz);
        break;
      }
    }
    if (waypoint.ground < -1e8) {
      // No clean low spot: keep the seeded fallback with a slope-side nudge.
      let bestGround = -1e9;
      for (let tries = 0; tries < 8; tries += 1) {
        const wx = 7600 + rng() * 2200;
        const wz = (rng() - 0.5) * 4000;
        const g = groundHeight(wx, wz);
        if (g > bestGround) { bestGround = g; waypoint.x = wx; waypoint.z = wz; }
      }
      if (bestGround > 160) {
        for (let wx = waypoint.x; wx > waypoint.x - 2500; wx -= 60) {
          const g = groundHeight(wx, waypoint.z);
          if (g <= 160) { waypoint.x = Math.max(7000, wx + 100); break; }
        }
        waypoint.ground = Math.min(160, groundHeight(waypoint.x, waypoint.z));
      } else waypoint.ground = bestGround;
    }
    waypoint.y = waypoint.ground + 120;
  }

  // ---- the aircraft --------------------------------------------------------------------
  const plane = {
    x: 0, y: 0, z: 0,
    heading: 0,   // radians, 0 = +X; increasing turns right (toward +Z)
    pitch: 0,     // + = nose up
    roll: 0,      // + = banked right
    speed: 0,
    throttle: 0.75,
    fuel: 1,
    damage: 0,
    gear: 1,      // 1 = wheels down
    onGround: false,
    alive: true,
    landed: false,
    stallTimer: 0,
  };
  const state = {
    plane, rings, waypoint, buildings, mission: '',
    ringsPassed: 0, time: 0, crashed: false, outcome: '',
  };

  function reset(missionId) {
    const missionStart = (MISSIONS.find((m) => m.id === missionId) || {}).start || PLANE.start;
    plane.x = missionStart.x; plane.y = missionStart.y; plane.z = missionStart.z;
    plane.heading = missionStart.heading; plane.pitch = 0; plane.roll = 0;
    plane.speed = missionStart.speed; plane.throttle = missionStart.throttle !== undefined ? missionStart.throttle : 0.75;
    plane.fuel = 1; plane.damage = 0; plane.gear = 1;
    plane.onGround = false; plane.alive = true; plane.landed = false;
    plane.stallTimer = 0;
    state.crashed = false; state.outcome = ''; state.time = 0; state.ringsPassed = 0;
    state.mission = missionId;
    placeMission();
    // Rings aim where the pilot starts: the first sits ahead on the nose, the rest walk on
    // with mild seed-driven offsets so the line bends but never needs a blind turn.
    let ringBearing = PLANE.start.heading;
    for (const ring of rings) {
      const ground = groundHeight(ring.x, ring.z);
      ring.y = Math.max(ground + RINGS.altitudeRange[0], plane.y + (rng() - 0.5) * 120);
      ringBearing = Math.max(ringBearing - 0.35,
        Math.min(ringBearing + 0.35, Math.atan2(ring.z - plane.z, ring.x - plane.x)));
      const distance = Math.hypot(ring.x - plane.x, ring.z - plane.z);
      ring.x = plane.x + Math.cos(ringBearing) * distance;
      ring.z = plane.z + Math.sin(ringBearing) * distance;
    }
  }

  /**
 * One fixed step. Controls: {throttle, pitch, roll, rudder} each -1..1.
 * Returns an EVENT_* bitmask of everything that happened this step.
 */
function step(dt, controls, fuelSeconds) {
    let events = EVENT_NONE;
    if (!plane.alive || plane.landed) return events;
    state.time += dt;

    // Fuel burns with throttle; the engine dies at zero but the glide continues. The nominal
    // mission fuel lasts the rated seconds at a typical 0.7 cruise throttle.
    plane.fuel = Math.max(0, plane.fuel - (0.15 + plane.throttle * 0.85) * dt / (fuelSeconds || PLANE.fuelSeconds));
    const throttleNow = plane.fuel > 0
      ? Math.max(0, Math.min(1, plane.throttle + controls.throttle * dt * 0.6))
      : 0;
    plane.throttle = throttleNow;

    // Rotation: controls are least effective when slow (a stall is a mush, not a spin).
    const authority = Math.min(1, Math.max(0.15, (plane.speed - 20) / PLANE.minFlySpeed));
    plane.roll += controls.roll * PLANE.rollRate * authority * dt;
    plane.roll = Math.max(-PLANE.rollLimit, Math.min(PLANE.rollLimit, plane.roll));
    // Pitch follows the stick with real inertia: the nose moves toward where the stick points,
    // instead of accumulating rate forever — and banked flight drops the nose a little.
    const pitchTarget = controls.pitch * PLANE.pitchLimit;
    const pitchResponse = (pitchTarget - plane.pitch) * 2.6 - Math.abs(Math.sin(plane.roll)) * 0.16;
    plane.pitch += pitchResponse * dt;
    plane.pitch = Math.max(-PLANE.pitchLimit, Math.min(PLANE.pitchLimit, plane.pitch));
    // Banked turns and the rudder both swing the heading. On the ground the wheels steer,
    // not the wings: the rudder is the only yaw authority and the bank levels out.
    const yawRate = plane.onGround
      ? controls.rudder * 0.55 - Math.sin(plane.roll) * 0.4
      : Math.sin(plane.roll) * PLANE.yawFromBank + controls.rudder * 0.5;
    plane.heading += yawRate * dt;
    if (plane.heading > Math.PI) plane.heading -= Math.PI * 2;
    if (plane.heading < -Math.PI) plane.heading += Math.PI * 2;

    // Speed: thrust falls off as the plane nears its top speed (a real propeller does), drag
    // is constant, and climbing/pulling trades airspeed for height.
    // Speed: thrust minus drag, plus the dive/climb energy trade. Covering ground fast is
    // fun, but the strip demands discipline: over the fence fast means floats or crashes.
    const thrust = throttleNow * PLANE.throttleAccel * Math.max(0, 1 - plane.speed / PLANE.maxSpeed);
    const climbRate = plane.speed * Math.sin(plane.pitch);
    plane.speed += (thrust - PLANE.dragDecel * 0.5 - climbRate * 0.9) * dt;
    // Trim drag so level flight at cruise throttle holds a steady speed instead of creeping.
    if (plane.onGround && plane.speed > PLANE.maxSpeed * 0.9) plane.speed = PLANE.maxSpeed * 0.9;
    plane.speed = Math.max(plane.onGround ? 0 : 12, Math.min(PLANE.maxSpeed * 1.2, plane.speed));

    // Position along the nose.
    const vx = Math.cos(plane.heading) * Math.cos(plane.pitch) * plane.speed;
    const vz = Math.sin(plane.heading) * Math.cos(plane.pitch) * plane.speed;
    const vy = Math.sin(plane.pitch) * plane.speed;
    plane.x += vx * dt;
    plane.z += vz * dt;
    plane.y += vy * dt;

    // Sink when too slow to fly: a stall is a mush, not a spin. Hysteresis keeps a plane
    // skimming at min speed from pulsing in and out of the mush every frame.
    const flying = plane.mush
      ? plane.speed >= PLANE.minFlySpeed + 2
      : plane.speed >= PLANE.minFlySpeed;
    plane.mush = !plane.onGround && !flying;
    if (plane.mush) {
      plane.stallTimer += dt;
      plane.y -= 34 * dt * Math.min(1, (PLANE.minFlySpeed - plane.speed) / 10 + 0.4);
      // Gravity trades height for speed even in a mush, so the nose drops toward recovery.
      plane.pitch = Math.max(-PLANE.pitchLimit, plane.pitch - 0.5 * dt);
    } else plane.stallTimer = 0;

    // Ground contact.
    const ground = groundHeight(plane.x, plane.z);
    if (plane.y <= ground + 2) {
      const gentle = plane.pitch < 0.12 && plane.pitch > -0.2 && Math.abs(plane.roll) < 0.3
        && plane.speed < PLANE.maxSpeed && plane.speed > 18;
      const isRunway = onRunway(plane.x, plane.z);
      if (plane.onGround || (isRunway && gentle && plane.gear > 0.5)) {
        // Rolling on the strip: hold the tarmac, brake when the throttle is cut.
        plane.y = ground + 2;
        plane.pitch = Math.max(plane.pitch - dt * 1.2, -0.02);
        plane.roll *= 0.85;
        plane.onGround = true;
        plane.speed = Math.max(0, plane.speed - (throttleNow < 0.05 ? 18 : 2) * dt);
        if (plane.speed < 10 && state.mission === 'land') {
          plane.landed = true;
          events |= EVENT_LANDED;
        }
        if (plane.speed > PLANE.minFlySpeed && plane.pitch > 0.05) plane.onGround = false;
      } else {
        // Hard contact: off the strip, badly angled, or gear up. One graze is damage, not
        // death — the pilot gets a second chance unless the impact is truly violent.
        // Skip repeated scrapes while already skidding; each new frame of skid costs a chunk.
        if (!plane.skidding) plane.damage += PLANE.scrapeDamage * (isRunway ? 0.5 : 0.8);
        plane.skidding = true;
        plane.onGround = true;
        plane.y = ground + 2;
        plane.pitch = Math.max(plane.pitch, 0.02);
        plane.roll *= 0.7;
        // Dragging the airframe along the ground sheds speed fast but not instantly — the
        // pilot feels it coming and can still fly out of a shallow graze.
        plane.speed = Math.max(0, plane.speed - 55 * dt);
        if (plane.damage >= PLANE.maxDamage) {
          plane.alive = false; state.crashed = true;
          state.outcome = 'Tore up on impact.';
          events |= EVENT_CRASH;
        }
      }
    } else {
      plane.skidding = false;
      plane.onGround = false;
      // Structure hits: buildings count as terrain.
      if (!plane.alive) return events;
      for (const b of buildings) {
        if (Math.abs(plane.x - b.x) < b.w && Math.abs(plane.z - b.z) < b.d && plane.y < ground + b.h) {
          plane.damage = PLANE.maxDamage;
          plane.alive = false; state.crashed = true;
          state.outcome = 'Flew into a building.';
          events |= EVENT_CRASH;
          break;
        }
      }
    }

    // Rings: pass within the radius in any direction — give the pilot a fair corridor: the
    // ring counts when the plane crosses its plane within 1.6 radii of the centre.
    for (const ring of rings) {
      if (ring.passed) continue;
      if (Math.abs(plane.x - ring.x) < 80
        && Math.hypot(plane.y - ring.y, plane.z - ring.z) < RINGS.radius * 1.6) {
        ring.passed = true;
        state.ringsPassed += 1;
        events |= EVENT_RING;
        if (state.ringsPassed === rings.length
          && (state.mission === 'rings' || state.mission === 'canyon')) {
          plane.landed = true; // mission complete; main sets the outcome text
          events |= EVENT_LANDED;
        }
      }
    }

    // Waypoint (low pass mission): reach it close to the ground.
    if (state.mission === 'lowrun' && !plane.landed
      && Math.hypot(plane.x - waypoint.x, plane.z - waypoint.z) < 200
      && plane.y < waypoint.ground + 90) {
      plane.landed = true;
      events |= EVENT_WAYPOINT | EVENT_LANDED;
    }
    return events;
  }

  placeMission();
  // The touchdown aim point for landing sorties: the runway threshold, at ground level.
  const landingTarget = () => ({ x: WORLD.runway.x0 + 120, z: WORLD.runway.z, y: groundHeight(WORLD.runway.x0 + 120, WORLD.runway.z) });
  return { state, plane, reset, step, groundHeight, heightAt, onRunway, rings, waypoint, buildings, landingTarget, GRID };
}
