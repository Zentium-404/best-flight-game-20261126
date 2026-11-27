// Every tuning number and colour in one place. All distances are metres, speeds m/s,
// times seconds; the renderer converts to pixels with its own focal length.

export const STEP = 1 / 60;

/** The logical canvas the game is authored at; the renderer scales it to the window. */
export const VIEW = { width: 1280, height: 720 };

export const WORLD = {
  /** Heightfield tiles span this square, centred on the origin. Beyond it the world fades to haze. */
  extent: 12000,
  seaLevel: 6,
  /** Runway: a strip along +X starting near the origin. */
  runway: { x0: -300, x1: 1500, width: 60, z: 0, heading: 0 },
  fogStart: 2500,
  fogEnd: 9000,
};

export const PLANE = {
  /** Full-throttle level speed, and the slow end of the envelope. */
  maxSpeed: 95,
  minFlySpeed: 42,
  stallSpeed: 38,
  /** Acceleration per second from throttle and from diving/climbing. */
  throttleAccel: 22,
  diveAccel: 26,
  dragDecel: 8,
  gravity: 9.8,
  /** Rotation rates, rad/s, at full control input. */
  pitchRate: 0.9,
  rollRate: 1.9,
  yawFromBank: 0.85,
  pitchLimit: 0.9,
  rollLimit: 1.3,
  /** Start of a sortie. */
  start: { x: -900, y: 260, z: 0, heading: 0, speed: 62 },
  fuelSeconds: 150,
  /** Damage taken per second when scraping the ground or a structure. */
  scrapeDamage: 28,
  maxDamage: 100,
};

export const RINGS = {
  count: 7,
  radius: 55,
  /** Rings are placed ahead of the plane along its start heading, spaced and offset by seed. */
  spacing: 900,
  offsetRange: 320,
  altitudeRange: [90, 320],
};

export const CAMERA = {
  /** Distance behind and above the aircraft, in metres. */
  back: 34,
  up: 10,
  /** Pixels per radian-ish: how strongly depth maps to screen size. */
  focal: 640,
};

export const MISSIONS = [
  {
    id: 'rings',
    name: 'RING RUN',
    brief: 'Fly through all 7 rings. Miss one and you go back for it.',
    fuelSeconds: 150,
  },
  {
    id: 'land',
    name: 'FINAL APPROACH',
    brief: 'Line up with the runway, slow down, and land level.',
    fuelSeconds: 120,
    start: { x: -1100, y: 80, z: 8, heading: 0, speed: 50, throttle: 0.5 },
  },
  {
    id: 'lowrun',
    name: 'LOW PASS',
    brief: 'Reach the waypoint below 80 m before the fuel runs out.',
    fuelSeconds: 170,
    start: { x: -600, y: 55, z: -40, heading: Math.atan2(1200 - -40, 8600 - -600) * 0.2, speed: 70, throttle: 0.9 },
  },
  {
    id: 'canyon',
    name: 'VALLEY DASH',
    brief: 'Through the rings, under 120 m, and land. Everything at once.',
    fuelSeconds: 150,
  },
];

/** The whole game wears this dusk palette; nothing hard-codes a colour elsewhere. */
export const PALETTE = {
  skyTop: '#0b1030',
  skyMid: '#23306b',
  skyLow: '#7a4a63',
  horizon: '#c97a4a',
  sun: '#f4c66a',
  sunHalo: 'rgba(244,198,106,0.35)',
  sea: '#1b2a4a',
  shore: '#2c4a52',
  plain: '#3a4a2f',
  plainLit: '#54633c',
  hill: '#4a3f2c',
  hillLit: '#6b5a38',
  mountain: '#3c3346',
  mountainLit: '#5c5270',
  snow: '#c8b8c4',
  haze: '#8a5a5e',
  runway: '#2c2c34',
  runwayEdge: '#d8d0b8',
  runwayStripe: '#e8e4d4',
  ring: '#f2a34c',
  ringLit: '#ffd98a',
  building: '#2e2a3a',
  buildingLit: '#443e52',
  planeBody: '#1a1d24',
  planePanel: '#2c313c',
  planeEdge: '#c8cdd8',
  planeAccent: '#e8b04a',
  glass: '#3a4a66',
  hud: '#9fe8c8',
  hudDim: 'rgba(159,232,200,0.45)',
  hudPanel: 'rgba(8,14,12,0.55)',
  warn: '#e86050',
  text: '#e8e4d4',
};

export const FONT = '"Courier New", monospace';

/** The mission each visit plays: the last choice, from this browser only. */
export const MISSION_KEY = 'duskflight.mission';
