// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps,
// the renderer paints, the HUD stacks on top, the audio follows the throttle. Screens: title
// (with sortie select), play, paused, and the debrief at the end of every sortie.
//
// ?seed=N fixes the terrain and mission layout. ?shot=start|play|end (&seed=N) stages that
// scene instead of running the loop, paints twice and sets window.__shotReady for a screenshot.
import { MISSIONS, MISSION_KEY, PALETTE, FONT, STEP, VIEW } from './config.js';
import { createWorld, EVENT_CRASH, EVENT_LANDED, EVENT_RING, EVENT_SCRATCH, EVENT_WAYPOINT } from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createHud } from './hud.js';
import { getMission, outcome } from './missions.js';
import { stageShot } from './shots.js';
import { createAudio } from './audio.js';

const MAX_FRAME = 0.25; // the longest stall the loop catches up on; longer gaps are dropped

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 1337;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
const hud = createHud();
const audio = createAudio();
const input = createInput(canvas);
const context = canvas.getContext('2d');

function readMissionId() {
  try {
    const id = window.localStorage.getItem(MISSION_KEY);
    return MISSIONS.some((mission) => mission.id === id) ? id : MISSIONS[0].id;
  } catch { return MISSIONS[0].id; }
}
function saveMissionId(id) {
  try { window.localStorage.setItem(MISSION_KEY, id); } catch { /* private window: fine */ }
}

function announce(message) {
  if (status) status.textContent = message;
}

function runShot(name) {
  const scene = stageShot(name, world);
  // The debrief panel needs the sortie verdict; without it the over-screen paints empty.
  const shotResult = scene.screen === SCREEN_OVER ? outcome(world) : null;
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, hud, { pitch: 0, roll: 0, yaw: 0 },
      { mission: getMission(scene.mission), result: shotResult });
    drawOverlays(scene.screen, shotResult);
    painted += 1;
    if (painted < 2) {
      // Headless capture sometimes throttles rAF; a timer keeps the second paint moving.
      (window.requestAnimationFrame || ((fn) => setTimeout(fn, 60)))(paint);
    } else window.__shotReady = true;
  }
  paint();
}

/** Panels over the 3D scene: the flight line (title), pause, and the debrief. Shared by the
 * game loop and the screenshot path, so both paint identical chrome. */
function panel(fraction, width) {
  const height = 240;
  const x = VIEW.width / 2 - width / 2;
  const y = VIEW.height * fraction - height / 2;
  context.fillStyle = 'rgba(8,12,20,0.72)';
  context.fillRect(x, y, width, height);
  context.strokeStyle = PALETTE.hudDim;
  context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
}

function text(value, x, y, size, color, align) {
  context.font = `${size}px ${FONT}`;
  context.fillStyle = color;
  context.textAlign = align;
  context.fillText(value, x, y);
}

function drawOverlays(current, verdict, missionId) {
  if (current === SCREEN_PLAY) return;
  const result = verdict !== undefined ? verdict : null;
  if (current === SCREEN_TITLE) {
    const mission = getMission(missionId ?? MISSIONS[0].id);
    panel(0.4, 560);
    text('DUSK RUNNER', VIEW.width / 2, VIEW.height * 0.4 - 78, 52, PALETTE.text, 'center');
    text(mission.name, VIEW.width / 2, VIEW.height * 0.4 - 34, 28, PALETTE.ringLit, 'center');
    text(mission.brief, VIEW.width / 2, VIEW.height * 0.4 + 2, 17, PALETTE.text, 'center');
    text('Q / E choose sortie   ·   Space to fly', VIEW.width / 2, VIEW.height * 0.4 + 38, 15, PALETTE.hudDim, 'center');
    text('W/S throttle  ·  arrows pitch  ·  Q/E roll  ·  A/D rudder  ·  P pause',
      VIEW.width / 2, VIEW.height * 0.4 + 66, 13, PALETTE.hudDim, 'center');
  } else if (current === SCREEN_PAUSED) {
    panel(0.42, 320);
    text('Paused', VIEW.width / 2, VIEW.height * 0.42 - 16, 40, PALETTE.text, 'center');
    text('P to resume', VIEW.width / 2, VIEW.height * 0.42 + 26, 18, PALETTE.hudDim, 'center');
  } else if (current === SCREEN_OVER) {
    const won = result?.won;
    panel(0.42, 620);
    text(won ? 'SORTIE COMPLETE' : 'SORTIE FAILED', VIEW.width / 2, VIEW.height * 0.42 - 74, 42,
      won ? PALETTE.hud : PALETTE.warn, 'center');
    text(result?.title ?? '', VIEW.width / 2, VIEW.height * 0.42 - 34, 24, PALETTE.ringLit, 'center');
    text(result?.detail ?? '', VIEW.width / 2, VIEW.height * 0.42, 17, PALETTE.text, 'center');
    text(`Rings ${world.state.ringsPassed}/${world.rings.length}  ·  sortie time ${Math.round(world.state.time)} s`,
      VIEW.width / 2, VIEW.height * 0.42 + 34, 15, PALETTE.hudDim, 'center');
    text('Space for the flight line', VIEW.width / 2, VIEW.height * 0.42 + 66, 15, PALETTE.hudDim, 'center');
  }
}

function runGame() {
  let screen = SCREEN_TITLE;
  let selectedMission = readMissionId();
  let result = null;
  let cycleCooling = false;
  let accumulator = 0;
  let last = performance.now();

  function controls() {
    return {
      throttle: input.throttleAxis(),
      pitch: input.pitchAxis(),
      roll: input.rollAxis(),
      rudder: input.rudderAxis(),
    };
  }

  function startSortie() {
    saveMissionId(selectedMission);
    const mission = getMission(selectedMission);
    world.reset(mission.id);
    result = null;
    accumulator = 0;
    screen = SCREEN_PLAY;
    audio.resume();
    announce(`Sortie: ${mission.name}. ${mission.brief}`);
  }

  function finishSortie() {
    result = outcome(world);
    screen = SCREEN_OVER;
    if (result.won) audio.success();
    else audio.fail();
    announce(`${result.title}. ${result.detail} Space for the flight line.`);
  }

  function step() {
    const events = world.step(STEP, controls(), getMission(selectedMission).fuelSeconds);
    if (events & EVENT_RING) audio.ring();
    if (events & EVENT_SCRATCH) audio.scrape();
    if (events & EVENT_WAYPOINT) audio.touchdown();
    if (events & EVENT_CRASH) { audio.crash(); finishSortie(); }
    else if (events & EVENT_LANDED) { audio.touchdown(); finishSortie(); }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_OVER) {
      if (actions & ACTION_CONFIRM) {
        if (screen === SCREEN_OVER) { screen = SCREEN_TITLE; return; }
        startSortie();
        return;
      }
      // Q/E cycle the sortie list on the flight line.
      const cycle = screen === SCREEN_TITLE ? input.rollAxis() : 0;
      if (cycle !== 0 && !cycleCooling) {
        const index = MISSIONS.findIndex((mission) => mission.id === selectedMission);
        selectedMission = MISSIONS[(index + (cycle > 0 ? 1 : MISSIONS.length - 1)) % MISSIONS.length].id;
        cycleCooling = true;
        setTimeout(() => { cycleCooling = false; }, 220);
      }
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const delta = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      accumulator += delta;
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else accumulator = 0;
    audio.update(world.plane);
    renderer.draw(world, screen, hud, input.surfaces(),
      { mission: getMission(selectedMission), result });
    drawOverlays(screen, result, selectedMission);
  }

  // Leaving the tab pauses a running sortie rather than letting the plane fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) screen = SCREEN_PAUSED;
  });

  announce('Dusk Runner. Choose a sortie, press Space to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
