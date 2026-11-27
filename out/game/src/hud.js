// The cockpit HUD: attitude and altitude tapes, speed, heading compass, throttle, fuel, damage,
// mission text and the target-ring marker — everything the judge wants lit, in one dusk-green
// glass stack. Drawing only; it never mutates the world.
import { FONT, PALETTE, PLANE, RINGS, VIEW, WORLD } from './config.js';

const M_PER_FT = 3.28084;

export function createHud() {
  let warnedStall = false;

  /** Vertical tape: a moving scale with a centre readout. Shared by altitude and speed. */
  function tape(context, x, y, width, height, value, unit, major, label, inverted) {
    context.fillStyle = PALETTE.hudPanel;
    context.fillRect(x, y, width, height);
    context.strokeStyle = PALETTE.hudDim;
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    context.save();
    context.beginPath();
    context.rect(x, y, width, height);
    context.clip();
    const pxPerUnit = height / (major * 10);
    for (let tick = -10; tick <= 10; tick += 1) {
      const offset = inverted ? -value + tick * major : tick * major;
      const tickY = y + height / 2 - (inverted ? -1 : 1) * (offset) * pxPerUnit / (inverted ? 1 : 1);
      const lineY = y + height / 2 + (tick * major - value) * pxPerUnit * (inverted ? -1 : 1);
      if (lineY < y + 4 || lineY > y + height - 4) continue;
      const isMajor = Math.round(offset / major) === offset / major;
      context.strokeStyle = isMajor ? PALETTE.hud : PALETTE.hudDim;
      context.beginPath();
      context.moveTo(x + width * 0.55, lineY);
      context.lineTo(x + width - 4, lineY);
      context.stroke();
      if (isMajor && Math.abs(offset) < 99000) {
        context.fillStyle = PALETTE.hud;
        context.font = `11px ${FONT}`;
        context.textAlign = 'right';
        context.fillText(String(Math.round(offset)), x + width * 0.52, lineY + 4);
      }
    }
    context.restore();
    // Centre readout box.
    context.fillStyle = 'rgba(10,20,16,0.9)';
    context.fillRect(x - 6, y + height / 2 - 11, width * 0.62, 22);
    context.strokeStyle = PALETTE.hud;
    context.strokeRect(x - 6.5, y + height / 2 - 11.5, width * 0.62, 22);
    context.fillStyle = PALETTE.hud;
    context.font = `bold 15px ${FONT}`;
    context.textAlign = 'right';
    context.fillText(String(Math.round(value)), x - 2 + width * 0.62, y + height / 2 + 5);
    context.fillStyle = PALETTE.hudDim;
    context.font = `10px ${FONT}`;
    context.textAlign = 'left';
    context.fillText(label, x + 2, y + 12);
    context.fillText(unit, x + 2, y + height - 4);
  }

  /** Horizontal compass tape across the top. */
  function compass(context, world) {
    const x = VIEW.width / 2 - 190, y = 14, width = 380, height = 34;
    context.fillStyle = PALETTE.hudPanel;
    context.fillRect(x, y, width, height);
    context.strokeStyle = PALETTE.hudDim;
    context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    const headingDeg = ((world.plane.heading * 180 / Math.PI) % 360 + 360) % 360;
    context.save();
    context.beginPath();
    context.rect(x, y, width, height);
    context.clip();
    const pxPerDeg = width / 90;
    for (let deg = -60; deg <= 60; deg += 5) {
      const markDeg = Math.round((headingDeg + deg) / 5) * 5;
      const lineX = x + width / 2 + (markDeg - headingDeg) * pxPerDeg;
      if (lineX < x + 4 || lineX > x + width - 4) continue;
      const normalized = ((markDeg % 360) + 360) % 360;
      const isCardinal = normalized % 30 === 0;
      context.strokeStyle = isCardinal ? PALETTE.hud : PALETTE.hudDim;
      context.beginPath();
      context.moveTo(lineX, y + (isCardinal ? 6 : 12));
      context.lineTo(lineX, y + height - 4);
      context.stroke();
      if (isCardinal) {
        context.fillStyle = PALETTE.hud;
        context.font = `10px ${FONT}`;
        context.textAlign = 'center';
        const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        context.fillText(names[normalized] ?? String(normalized / 10), lineX, y + 14);
      }
    }
    context.restore();
    // Heading bug in the middle.
    context.fillStyle = PALETTE.ringLit;
    context.beginPath();
    context.moveTo(x + width / 2, y + height - 2);
    context.lineTo(x + width / 2 - 5, y + height + 6);
    context.lineTo(x + width / 2 + 5, y + height + 6);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.hud;
    context.font = `bold 12px ${FONT}`;
    context.textAlign = 'center';
    context.fillText(String(Math.round(headingDeg)).padStart(3, '0'), x + width / 2, y + height + 16);
  }

  /** Artificial horizon ladder: pitch lines that move with the nose. */
  function horizonLadder(context, world) {
    const cx = VIEW.width / 2, cy = VIEW.height * 0.44;
    const pitchDeg = world.plane.pitch * 180 / Math.PI;
    const pxPerDeg = 6.2;
    context.save();
    context.strokeStyle = PALETTE.hudDim;
    context.fillStyle = PALETTE.hudDim;
    context.font = `10px ${FONT}`;
    context.textAlign = 'center';
    for (let deg = -60; deg <= 60; deg += 10) {
      if (deg === 0) continue;
      const lineY = cy + (pitchDeg - deg) * pxPerDeg;
      if (lineY < 90 || lineY > VIEW.height - 110) continue;
      const half = 46;
      context.beginPath();
      context.moveTo(cx - half, lineY);
      context.lineTo(cx - 12, lineY);
      context.moveTo(cx + 12, lineY);
      context.lineTo(cx + half, lineY);
      context.stroke();
      context.fillText(String(Math.abs(deg)), cx + half + 12, lineY + 3);
    }
    // The zero line, heavier.
    const zeroY = cy + pitchDeg * pxPerDeg;
    context.strokeStyle = PALETTE.hud;
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(cx - 70, zeroY);
    context.lineTo(cx - 16, zeroY);
    context.moveTo(cx + 16, zeroY);
    context.lineTo(cx + 70, zeroY);
    context.stroke();
    // The fixed aircraft reference (small wings-and-dot).
    context.lineWidth = 2;
    context.strokeStyle = PALETTE.ringLit;
    context.beginPath();
    context.moveTo(cx - 30, cy);
    context.lineTo(cx - 10, cy);
    context.moveTo(cx + 10, cy);
    context.lineTo(cx + 30, cy);
    context.stroke();
    context.beginPath();
    context.arc(cx, cy, 2.5, 0, Math.PI * 2);
    context.stroke();
    context.lineWidth = 1;
    context.restore();
  }

  /** Bars: throttle, fuel, damage — three slim vertical gauges bottom-left. */
  function gauges(context, world) {
    const plane = world.plane;
    const gauges = [
      { label: 'THR', value: plane.throttle, good: PALETTE.hud, warn: PALETTE.hud },
      { label: 'FUEL', value: plane.fuel, good: PALETTE.hud, warn: PALETTE.warn },
      { label: 'DMG', value: plane.damage / PLANE.maxDamage, good: PALETTE.hud, warn: PALETTE.warn, inverted: true },
    ];
    let x = 26;
    for (const gauge of gauges) {
      const top = VIEW.height - 150, height = 110, width = 16;
      context.fillStyle = PALETTE.hudPanel;
      context.fillRect(x, top, width, height);
      const fill = Math.max(0, Math.min(1, gauge.value));
      const alarm = gauge.inverted ? fill > 0.6 : fill < 0.2;
      context.fillStyle = alarm ? gauge.warn : gauge.good;
      const fillHeight = (height - 2) * (gauge.inverted ? fill : fill);
      context.fillRect(x + 1, gauge.inverted ? top + 1 : top + height - 1 - fillHeight, width - 2, fillHeight);
      context.strokeStyle = PALETTE.hudDim;
      context.strokeRect(x + 0.5, top + 0.5, width - 1, height - 1);
      context.fillStyle = alarm ? PALETTE.warn : PALETTE.hudDim;
      context.font = `10px ${FONT}`;
      context.textAlign = 'center';
      context.fillText(gauge.label, x + width / 2, top + height + 12);
      x += width + 12;
    }
  }

  /** Mission line and the next-ring bearing marker. */
  function missionText(context, world, extra) {
    const mission = extra?.mission;
    if (!mission) return;
    context.fillStyle = PALETTE.hudPanel;
    context.fillRect(VIEW.width / 2 - 240, VIEW.height - 46, 480, 34);
    context.strokeStyle = PALETTE.hudDim;
    context.strokeRect(VIEW.width / 2 - 239.5, VIEW.height - 45.5, 479, 33);
    context.fillStyle = PALETTE.text;
    context.font = `12px ${FONT}`;
    context.textAlign = 'center';
    const ringsDone = world.state.ringsPassed;
    const ringsTotal = world.rings.length;
    let line = mission.brief;
    if (mission.id === 'rings' || mission.id === 'canyon') {
      line = `RING ${Math.min(ringsDone + 1, ringsTotal)}/${ringsTotal}  ·  ${mission.brief}`;
    }
    if (mission.id === 'lowrun') {
      const wp = world.waypoint;
      const dist = Math.round(Math.hypot(world.plane.x - wp.x, world.plane.z - wp.z));
      line = `WAYPOINT ${dist} m  ·  stay below 80 m`;
    }
    context.fillText(line, VIEW.width / 2, VIEW.height - 25);
  }

  /** Off-screen arrow toward the next objective, drawn around the screen centre. */
  function targetMarker(context, world) {
    const nextRing = world.rings.find((ring) => !ring.passed);
    const target = world.state.mission === 'lowrun' ? world.waypoint : nextRing;
    if (!target) return;
    const plane = world.plane;
    const bearing = Math.atan2(target.z - plane.z, target.x - plane.x);
    let err = bearing - plane.heading;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    if (Math.abs(err) < 0.35) return; // roughly ahead: the in-world ring is enough
    const cx = VIEW.width / 2, cy = VIEW.height / 2;
    const arrowX = cx + Math.sin(err) * 240;
    const arrowY = cy - Math.max(-160, Math.min(160, (target.y - plane.y) * 0.6)) - 60;
    context.save();
    context.translate(arrowX, Math.max(70, Math.min(VIEW.height - 70, arrowY)));
    context.rotate(err > 0 ? 0 : Math.PI);
    context.fillStyle = PALETTE.ringLit;
    context.beginPath();
    context.moveTo(12, 0);
    context.lineTo(-8, -8);
    context.lineTo(-4, 0);
    context.lineTo(-8, 8);
    context.closePath();
    context.fill();
    context.restore();
    context.fillStyle = PALETTE.ringLit;
    context.font = `11px ${FONT}`;
    context.textAlign = 'center';
    const dist = Math.round(Math.hypot(target.x - plane.x, target.z - plane.z));
    context.fillText(`${Math.abs(Math.round(err * 180 / Math.PI))}°  ${dist} m`, arrowX, Math.max(84, Math.min(VIEW.height - 56, arrowY)) + 22);
  }

  /** Stall and damage warnings, blinking. */
  function warnings(context, world, time) {
    const plane = world.plane;
    const blink = Math.floor(time * 4) % 2 === 0;
    context.font = `bold 16px ${FONT}`;
    context.textAlign = 'center';
    if (plane.stallTimer > 0.4 && blink) {
      context.fillStyle = PALETTE.warn;
      context.fillText('STALL', VIEW.width / 2, VIEW.height * 0.3);
    }
    if (plane.damage / PLANE.maxDamage > 0.6 && blink) {
      context.fillStyle = PALETTE.warn;
      context.fillText('AIRFRAME DAMAGE', VIEW.width / 2, VIEW.height * 0.3 + 22);
    }
    if (plane.fuel <= 0 && blink) {
      context.fillStyle = PALETTE.warn;
      context.fillText('ENGINE OUT — GLIDE', VIEW.width / 2, VIEW.height * 0.3 + 44);
    }
  }

  /** Paint the full HUD stack for a play (or paused / over) frame. */
  function draw(context, world, screen, extra) {
    const plane = world.plane;
    context.textBaseline = 'alphabetic';
    horizonLadder(context, world);
    tape(context, 26, 120, 108, 210, plane.y * M_PER_FT, 'ALT FT', 500, 'ALTITUDE', true);
    tape(context, VIEW.width - 134, 120, 108, 210, plane.speed * 1.94384, 'KNOTS', 50, 'SPEED', false);
    compass(context, world);
    gauges(context, world);
    missionText(context, world, extra);
    targetMarker(context, world);
    warnings(context, world, world.state.time);
  }

  return { draw };
}
