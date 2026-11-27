// The 3D renderer: a chase camera behind the aircraft looks out over a projected heightfield.
// Drawing only — world state in, pixels out. The camera is horizon-locked: it banks a fraction
// of the aircraft's roll so the horizon never spins, and pitches a fraction so climbs still read.
import { CAMERA, FONT, PALETTE, RINGS, VIEW, WORLD } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

/** Row depths in metres: geometric, so the near ground is dense and the horizon still lands. */
const ROW_DEPTHS = [];
{
  let depth = 9;
  for (let row = 0; row < 34; row += 1) {
    ROW_DEPTHS.push(depth);
    depth *= 1.27;
  }
}
const COLS = 24;         // lateral samples per row
const NEAR = 2;          // metres: closer than this is behind the camera
const HORIZON_Y = VIEW.height * 0.56;

/** Sun direction, fixed for the whole game (dusk light from the left of the start heading). */
const SUN = { x: -0.55, z: -0.83 };

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, t) {
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };

  function resize() {
    // Lock the canvas backing store to the design resolution (VIEW): screenshots and the
    // game both render at 1280x720, CSS scales it to the window. Deterministic pixels.
    canvas.width = VIEW.width;
    canvas.height = VIEW.height;
    view.scale = 1;
    view.x = 0;
    view.y = 0;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align = 'left') {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  // Palette pre-converted, for the per-face mixing.
  const P = {};
  for (const key of ['sea', 'shore', 'plain', 'plainLit', 'hill', 'hillLit',
    'mountain', 'mountainLit', 'snow', 'haze', 'runway']) P[key] = hexToRgb(PALETTE[key]);

  const CAM_FOCAL = 280;

  /**
   * Project a world point into camera space: x right, y up, z forward (metres).
   * Returns a fresh object: callers hold several corners at once, so sharing scratch state
   * here would make every quad collapse onto its last corner.
   */
  function project(px, py, pz, cam) {
    // Camera-space transform, hand-rolled. Order matters: yaw → pitch → roll, each a
    // single rotation, with right/forward derived from the yaw basis directly (a rotation
    // matrix here was slower and read worse).
    const dx = px - cam.x, dy = py - cam.y, dz = pz - cam.z;
    // Yaw: rotate so the nose points along +Z. Forward axis is (cos yaw, sin yaw);
    // right is its left-perpendicular — swapping the sign here flips the world L/R,
    // which is exactly the bug that once mirrored the terrain.
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const right = dx * sy - dz * cy;
    const forward = dx * cy + dz * sy;
    // Pitch: rotate about the right axis.
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const up = dy * cp - forward * sp;
    const depth = dy * sp + forward * cp;
    // Roll: a partial roll keeps the horizon steady while the wing lifts.
    const cr = Math.cos(cam.rollView), sr = Math.sin(cam.rollView);
    return {
      x: right * cr - up * sr,
      y: right * sr + up * cr,
      z: depth,
    };
  }

  const screenX = (p) => VIEW.width / 2 + (p.x * CAM_FOCAL) / p.z;
  const screenY = (p) => HORIZON_Y - (p.y * CAM_FOCAL) / p.z;

  /** Paint one frame: sky, terrain, objects, aircraft, then whatever hud.js adds on top. */
  function draw(world, screen, hud, surfaces, extra) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#0a0d18';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    context.save();
    context.beginPath();
    context.rect(0, 0, VIEW.width, VIEW.height);
    context.clip();

    const plane = world.plane;
    const cam = {
      x: plane.x - Math.cos(plane.heading) * CAMERA.back,
      z: plane.z - Math.sin(plane.heading) * CAMERA.back,
      y: plane.y + CAMERA.up,
      yaw: plane.heading,
      pitch: plane.pitch * 0.4 - 0.06,
      rollView: -plane.roll * 0.3,
    };

    drawSky(cam);
    drawTerrain(world, cam);
    drawBuildings(world, cam);
    drawRings(world, cam);
    drawWaypoint(world, cam);
    drawAircraft(world, surfaces, cam);
    if (screen === SCREEN_PLAY || screen === SCREEN_OVER || screen === SCREEN_PAUSED) {
      hud.draw(context, world, screen, extra);
    }
    context.restore();
  }

  // ---- sky -----------------------------------------------------------------------------
  /** The visual horizon: where infinitely distant level ground lands on screen. Must match
   *  drawSky — if the two disagree, a band of background shows at the skyline. */
  function horizonY(cam) {
    // Sea 8 km out through the camera rotation — robust for any pitch convention.
    const far = project(cam.x + Math.sin(cam.yaw) * 8000, cam.y - 60, cam.z + Math.cos(cam.yaw) * 8000, cam);
    return screenY(far);
  }

  function drawSky(cam) {
    const horizon = horizonY(cam);
    // Sky only above the horizon line: below it the terrain (or near-ground haze) belongs.
    const gradient = context.createLinearGradient(0, horizon - 520, 0, horizon + 4);
    gradient.addColorStop(0, PALETTE.skyTop);
    gradient.addColorStop(0.42, PALETTE.skyMid);
    gradient.addColorStop(0.78, PALETTE.skyLow);
    gradient.addColorStop(1, PALETTE.horizon);
    context.fillStyle = gradient;
    context.fillRect(0, 0, VIEW.width, Math.max(0, horizon + 4));
    // Beneath the horizon: the dusk ground tone the nearest terrain rows will paint over.
    context.fillStyle = mix(hexToRgb(PALETTE.hill), P.haze, 0.5);
    context.fillRect(0, Math.max(0, horizon + 4), VIEW.width, VIEW.height);

    // Stars, faint, high up and fixed to the sky.
    context.fillStyle = 'rgba(232,228,212,0.5)';
    for (let index = 0; index < 46; index += 1) {
      const sx = (index * 613) % VIEW.width;
      const sy = (index * 137) % Math.max(1, Math.round(horizon - 250));
      context.fillRect(sx, sy, 1.6, 1.6);
    }

    // The sun, low ahead-left, with a soft halo.
    const sun = project(cam.x + SUN.x * 9000, 420, cam.z + SUN.z * 9000, cam);
    if (sun.z > NEAR) {
      const sx = screenX(sun), sy = screenY(sun);
      const halo = context.createRadialGradient(sx, sy, 8, sx, sy, 210);
      halo.addColorStop(0, 'rgba(255,206,120,0.55)');
      halo.addColorStop(0.35, 'rgba(240,170,100,0.22)');
      halo.addColorStop(1, 'rgba(240,160,90,0)');
      context.fillStyle = halo;
      context.beginPath();
      context.arc(sx, sy, 210, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = PALETTE.sun;
      context.beginPath();
      context.arc(sx, sy, 30, 0, Math.PI * 2);
      context.fill();
    }

    // Haze band that softens the skyline into the ground.
    const haze = context.createLinearGradient(0, horizon - 60, 0, horizon + 40);
    haze.addColorStop(0, 'rgba(196,132,96,0)');
    haze.addColorStop(0.62, 'rgba(200,140,100,0.55)');
    haze.addColorStop(1, 'rgba(190,130,95,0.25)');
    context.fillStyle = haze;
    context.fillRect(0, horizon - 60, VIEW.width, 100);
  }

  // ---- terrain -------------------------------------------------------------------------
  /** The heightfield as a perspective grid of shaded quads, drawn back to front. */
  function drawTerrain(world, cam) {
    const cosH = Math.cos(cam.yaw), sinH = Math.sin(cam.yaw);
    // The frustum's half-width at any depth, so the near rows reach the screen edges instead
    // of leaving a wedge of sky under the horizon. 1.25 gives margin for the roll.
    const halfWidthAt = (depth) => depth * (VIEW.width * 0.5 / CAM_FOCAL) * 1.35;

    const grid = [];
    for (let row = 0; row < ROW_DEPTHS.length; row += 1) {
      const depth = ROW_DEPTHS[row];
      const halfSpan = halfWidthAt(depth);
      const line = [];
      for (let col = 0; col < COLS; col += 1) {
        const lateral = ((col / (COLS - 1)) * 2 - 1) * halfSpan;
        // Same yaw basis project() uses: forward (cosH, sinH) plus its left perpendicular.
        // Building the grid in this basis is what keeps the quads glued to the view —
        // sampling world-space grid cells instead made the horizon rows slide sideways
        // whenever the camera yawed.
        const wx = cam.x + cosH * depth + sinH * lateral;
        const wz = cam.z + sinH * depth - cosH * lateral;
        line.push({ wx, wz, h: world.heightAt(wx, wz) });
      }
      grid.push(line);
    }

    for (let row = grid.length - 2; row >= 0; row -= 1) {
      const near = grid[row], far = grid[row + 1];
      for (let col = 0; col < COLS - 1; col += 1) {
        const a = near[col], b = near[col + 1], c = far[col + 1], d = far[col];
        const pa = project(a.wx, a.h, a.wz, cam);
        const visible = pa.z > NEAR;
        const ax = visible ? screenX(pa) : null, ay = visible ? screenY(pa) : null;
        if (ax === null) continue;
        const pb = project(b.wx, b.h, b.wz, cam);
        const pc = project(c.wx, c.h, c.wz, cam);
        const pd = project(d.wx, d.h, d.wz, cam);
        if (pb.z <= NEAR || pc.z <= NEAR || pd.z <= NEAR) continue;

        // Off-screen quads cost nothing to skip.
        const minX = Math.min(ax, screenX(pb), screenX(pc), screenX(pd));
        const maxX = Math.max(ax, screenX(pb), screenX(pc), screenX(pd));
        if (maxX < -30 || minX > VIEW.width + 30) continue;

        const meanH = (a.h + b.h + c.h + d.h) / 4;
        const slope = ((c.h + d.h) - (a.h + b.h)) / 2; // + when the ground rises away
        const camDist = Math.hypot((a.wx + c.wx) / 2 - cam.x, (a.wz + c.wz) / 2 - cam.z);

        let rgb;
        if (meanH < WORLD.seaLevel + 0.5) rgb = P.sea;
        else if (meanH < WORLD.seaLevel + 12) rgb = P.shore;
        else if (meanH > 300 && slope > -20) rgb = P.snow;
        else if (meanH > 170) rgb = P.mountainLit;
        else if (meanH > 120) rgb = P.mountain;
        else if (meanH > 60) rgb = P.hillLit;
        else if (meanH > 25) rgb = P.hill;
        else rgb = slope > 4 ? P.plainLit : P.plain;

        // Light from the sun side: faces tilted toward the light read brighter.
        const lit = 0.72 + Math.max(0, Math.min(1, slope * 0.02)) + (meanH > 100 ? 0.12 : 0);
        const shaded = [rgb[0] * lit, rgb[1] * lit, rgb[2] * lit];
        // Distance haze: the far grid melts into the horizon colour.
        const fog = Math.max(0, Math.min(1, (camDist - WORLD.fogStart) / (WORLD.fogEnd - WORLD.fogStart)));
        context.fillStyle = mix(shaded, P.haze, fog * 0.82);
        context.beginPath();
        context.moveTo(ax, ay);
        context.lineTo(screenX(pb), screenY(pb));
        context.lineTo(screenX(pc), screenY(pc));
        context.lineTo(screenX(pd), screenY(pd));
        context.closePath();
        context.fill();
      }
    }
    drawRunway(world, cam);
  }

  /** The runway: one quad, edge lines, piano keys and centre dashes, drawn over the terrain. */
  function drawRunway(world, cam) {
    const rw = WORLD.runway;
    const corner = (wx, wz) => {
      const p = project(wx, world.groundHeight(wx, wz) + 0.35, wz, cam);
      return p.z > NEAR ? { x: screenX(p), y: screenY(p), z: p.z } : null;
    };
    const c0 = corner(rw.x0, rw.z - rw.width / 2);
    const c1 = corner(rw.x1, rw.z - rw.width / 2);
    const c2 = corner(rw.x1, rw.z + rw.width / 2);
    const c3 = corner(rw.x0, rw.z + rw.width / 2);
    if (!c0 || !c1 || !c2 || !c3) return;
    context.fillStyle = PALETTE.runway;
    context.beginPath();
    context.moveTo(c0.x, c0.y);
    context.lineTo(c1.x, c1.y);
    context.lineTo(c2.x, c2.y);
    context.lineTo(c3.x, c3.y);
    context.closePath();
    context.fill();
    // Edge strokes: the strip's outline is what makes it read as tarmac instead of a
    // brown smear when the sun haze washes it out at distance.
    context.strokeStyle = PALETTE.runwayEdge;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(c0.x, c0.y); context.lineTo(c1.x, c1.y);
    context.moveTo(c3.x, c3.y); context.lineTo(c2.x, c2.y);
    context.stroke();
    // Threshold piano keys at the near end: something to line up on.
    const keys = 6;
    for (let key = 0; key < keys; key += 1) {
      const z0 = rw.z - rw.width / 2 + (rw.width / keys) * key + rw.width / (keys * 4);
      const z1 = z0 + rw.width / (keys * 2);
      const k0 = corner(rw.x0 + 12, z0), k1 = corner(rw.x0 + 70, z0);
      const k2 = corner(rw.x0 + 70, z1), k3 = corner(rw.x0 + 12, z1);
      if (!k0 || !k1 || !k2 || !k3) continue;
      context.fillStyle = PALETTE.runwayStripe;
      context.beginPath();
      context.moveTo(k0.x, k0.y); context.lineTo(k1.x, k1.y);
      context.lineTo(k2.x, k2.y); context.lineTo(k3.x, k3.y);
      context.closePath();
      context.fill();
    }
    // Centre dashes down the strip.
    context.strokeStyle = PALETTE.runwayStripe;
    context.lineWidth = 1.6;
    for (let dash = 1; dash < 14; dash += 2) {
      const wx0 = rw.x0 + ((rw.x1 - rw.x0) * dash) / 14;
      const wx1 = wx0 + (rw.x1 - rw.x0) / 14;
      const p0 = corner(wx0, rw.z), p1 = corner(wx1, rw.z);
      if (!p0 || !p1) continue;
      context.beginPath();
      context.moveTo(p0.x, p0.y);
      context.lineTo(p1.x, p1.y);
      context.stroke();
    }
  }

  // ---- objects -------------------------------------------------------------------------
  function drawBuildings(world, cam) {
    for (const b of world.buildings) {
      const base = world.groundHeight(b.x, b.z);
      const bottom = project(b.x, base, b.z, cam);
      if (bottom.z <= NEAR) continue;
      const bx = screenX(bottom), by = screenY(bottom);
      const topPoint = project(b.x, base + b.h, b.z, cam);
      const ty = screenY(topPoint);
      if (bx < -80 || bx > VIEW.width + 80) continue;
      const scale = CAM_FOCAL / bottom.z;
      const width = Math.max(2, b.w * scale);
      const height = Math.max(2, by - ty);
      context.fillStyle = PALETTE.building;
      context.fillRect(bx - width / 2, ty, width, height);
      context.fillStyle = PALETTE.buildingLit;
      context.fillRect(bx - width / 2, ty, width * 0.32, height);
      // A couple of lit windows, so the settlement reads as inhabited at dusk.
      context.fillStyle = 'rgba(244,198,106,0.75)';
      for (let window = 0; window < 3; window += 1) {
        const wy = ty + height * (0.25 + window * 0.22);
        context.fillRect(bx - width * 0.1, wy, Math.max(1, width * 0.12), Math.max(1, height * 0.07));
      }
    }
  }

  /** Target rings as standing circles; the next one is lit, doubled and labelled. */
  function drawRings(world, cam) {
    const next = world.rings.find((ring) => !ring.passed) ?? null;
    for (const ring of world.rings) {
      const p = project(ring.x, ring.y, ring.z, cam);
      if (p.z <= NEAR) continue;
      const sx = screenX(p), sy = screenY(p);
      const radius = (RINGS.radius * CAM_FOCAL) / p.z;
      if (radius < 1.2 || sx < -radius || sx > VIEW.width + radius) continue;
      const isNext = ring === next;
      context.strokeStyle = ring.passed ? 'rgba(159,232,200,0.25)' : isNext ? PALETTE.ringLit : PALETTE.ring;
      context.lineWidth = Math.max(1.2, radius * 0.055);
      context.beginPath();
      context.ellipse(sx, sy, radius, radius, 0, 0, Math.PI * 2);
      context.stroke();
      if (isNext) {
        context.strokeStyle = 'rgba(255,217,138,0.55)';
        context.lineWidth = Math.max(1, radius * 0.02);
        context.beginPath();
        context.ellipse(sx, sy, radius * 1.22, radius * 1.22, 0, 0, Math.PI * 2);
        context.stroke();
        context.fillStyle = PALETTE.ringLit;
        context.font = `${Math.max(10, Math.min(16, radius * 0.22))}px ${FONT}`;
        context.textAlign = 'center';
        const distance = Math.round(Math.hypot(ring.x - world.plane.x, ring.z - world.plane.z));
        context.fillText(`${distance} m`, sx, sy + radius + 16);
      }
    }
  }

  function drawWaypoint(world, cam) {
    if (world.state.mission !== 'lowrun') return;
    const wp = world.waypoint;
    const base = world.groundHeight(wp.x, wp.z);
    for (let level = 0; level < 3; level += 1) {
      const p = project(wp.x, base + 16 + level * 24, wp.z, cam);
      if (p.z <= NEAR) continue;
      const sx = screenX(p), sy = screenY(p);
      const radius = (90 * CAM_FOCAL) / p.z;
      if (radius < 2) continue;
      context.strokeStyle = 'rgba(255,217,138,0.8)';
      context.lineWidth = 2;
      context.beginPath();
      context.ellipse(sx, sy, radius, radius * 0.16, 0, 0, Math.PI * 2);
      context.stroke();
    }
  }

  /**
   * The aircraft in chase view: a low-wing silhouette in the lower frame, banked with the
   * wings, ailerons and elevator visibly deflecting with the stick. Dimensions are metres,
   * converted with the pixel scale at the aircraft's own distance from the camera.
   */
  function drawAircraft(world, surfaces, cam) {
    const plane = world.plane;
    const p = project(plane.x, plane.y, plane.z, cam);
    if (p.z <= NEAR) return;
    const scale = CAM_FOCAL / p.z;      // pixels per metre at the aircraft
    const cx = screenX(p), cy = screenY(p) + 6;

    const span = 5.2 * scale;           // half wingspan, 10.4 m tip to tip
    const bank = plane.roll * 0.9;
    const aileron = (surfaces?.roll ?? 0) * 2.2;
    const elevator = (surfaces?.pitch ?? 0) * 2.6;

    context.save();
    context.translate(cx, cy);
    context.rotate(bank);

    // Wing: low, slightly swept, seen from behind and above.
    context.fillStyle = PALETTE.planeBody;
    context.beginPath();
    context.moveTo(-span, 1.2 * scale);
    context.lineTo(-span * 0.9, -0.5 * scale);
    context.lineTo(-1.6 * scale, -1.1 * scale);
    context.lineTo(1.6 * scale, -1.1 * scale);
    context.lineTo(span * 0.9, -0.5 * scale);
    context.lineTo(span, 1.2 * scale);
    context.lineTo(span * 0.86, 1.9 * scale);
    context.lineTo(-span * 0.86, 1.9 * scale);
    context.closePath();
    context.fill();
    // Dusk rim light along the leading edge, from the low sun — this is what makes the
    // silhouette look lit rather than a flat cut-out.
    context.strokeStyle = 'rgba(250,190,120,0.8)';
    context.lineWidth = Math.max(1, 0.22 * scale);
    context.beginPath();
    context.moveTo(-span, 1.2 * scale);
    context.lineTo(-span * 0.9, -0.5 * scale);
    context.lineTo(-1.6 * scale, -1.1 * scale);
    context.lineTo(1.6 * scale, -1.1 * scale);
    context.lineTo(span * 0.9, -0.5 * scale);
    context.lineTo(span, 1.2 * scale);
    context.stroke();
    // Ailerons: hinged at the trailing edge, deflecting with roll.
    context.strokeStyle = 'rgba(200,205,216,0.75)';
    context.lineWidth = Math.max(1, 0.16 * scale);
    for (const side of [-1, 1]) {
      context.beginPath();
      context.moveTo(side * span * 0.88, 1.85 * scale);
      context.lineTo(side * span * 0.62, 1.85 * scale + side * aileron * 0.5 * scale);
      context.stroke();
    }

    // Tailplane, nearest the camera, with the fin on top.
    context.fillStyle = PALETTE.planePanel;
    context.beginPath();
    context.moveTo(-2.5 * scale, 3.1 * scale);
    context.lineTo(-0.5 * scale, 2.6 * scale);
    context.lineTo(0.5 * scale, 2.6 * scale);
    context.lineTo(2.5 * scale, 3.1 * scale);
    context.lineTo(2.2 * scale, 3.6 * scale);
    context.lineTo(-2.2 * scale, 3.6 * scale);
    context.closePath();
    context.fill();
    context.beginPath();
    context.moveTo(-0.35 * scale, 3.5 * scale);
    context.lineTo(-0.2 * scale, 0.6 * scale);
    context.lineTo(0.55 * scale, 0.7 * scale);
    context.lineTo(0.6 * scale, 3.5 * scale);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.planeAccent;
    context.fillRect(-0.18 * scale, 0.9 * scale, 0.5 * scale, 0.55 * scale);
    // Elevator hinge line, deflecting with pitch.
    context.strokeStyle = 'rgba(200,205,216,0.7)';
    context.beginPath();
    context.moveTo(-2.3 * scale, 3.45 * scale + elevator * 0.15 * scale);
    context.lineTo(2.3 * scale, 3.45 * scale + elevator * 0.15 * scale);
    context.stroke();

    // Fuselage spine and canopy.
    context.fillStyle = PALETTE.planePanel;
    context.beginPath();
    context.moveTo(-0.85 * scale, 3.4 * scale);
    context.quadraticCurveTo(-1.0 * scale, 0.4 * scale, -0.55 * scale, -2.6 * scale);
    context.lineTo(0.55 * scale, -2.6 * scale);
    context.quadraticCurveTo(1.0 * scale, 0.4 * scale, 0.85 * scale, 3.4 * scale);
    context.closePath();
    context.fill();
    const glass = context.createLinearGradient(0, -2.2 * scale, 0, 0.4 * scale);
    glass.addColorStop(0, '#5b7396');
    glass.addColorStop(1, '#22303f');
    context.fillStyle = glass;
    context.beginPath();
    context.ellipse(0, -0.7 * scale, 0.62 * scale, 1.5 * scale, 0, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = 'rgba(232,176,74,0.7)';
    context.lineWidth = Math.max(1, 0.09 * scale);
    context.beginPath();
    context.moveTo(0, 0.72 * scale);
    context.lineTo(0, -2.18 * scale);
    context.stroke();

    // Wingtip lights: red to port, green to starboard — the dusk read.
    context.fillStyle = '#e05050';
    context.beginPath();
    context.arc(-span * 0.96, 0.9 * scale, Math.max(1.2, 0.22 * scale), 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#40d070';
    context.beginPath();
    context.arc(span * 0.96, 0.9 * scale, Math.max(1.2, 0.22 * scale), 0, Math.PI * 2);
    context.fill();

    // Prop disc at the nose, spinning with the engine.
    if (plane.fuel > 0 && plane.speed > 5) {
      context.strokeStyle = 'rgba(230,230,220,0.18)';
      context.lineWidth = Math.max(1, 0.28 * scale);
      context.beginPath();
      context.ellipse(0, -2.85 * scale, 1.45 * scale, 0.32 * scale, 0, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, project, text };
}
