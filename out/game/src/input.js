// Keyboard input for a flight model: W/S throttle, Arrow Up/Down pitch, A/D rudder,
// Q/E roll, Space a one-shot confirm. Held state is polled; presses are queued as flags.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

const PITCH_DOWN = new Set(['ArrowUp']);
const PITCH_UP = new Set(['ArrowDown']);
const THROTTLE_UP = new Set(['KeyW']);
const THROTTLE_DOWN = new Set(['KeyS']);
const ROLL_LEFT = new Set(['KeyQ']);
const ROLL_RIGHT = new Set(['KeyE']);
const RUDDER_LEFT = new Set(['KeyA']);
const RUDDER_RIGHT = new Set(['KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

/** Mouse pitch/roll when the pointer is held down: the offset from centre drives the stick. */
const MOUSE_ZONE = 0.18;

export function createInput(target) {
  const held = new Set();
  let actions = 0;
  let mouseEngaged = false;
  let mouseX = 0; // -1..1 across the window
  let mouseY = 0;

  const tracked = [
    ...PITCH_DOWN, ...PITCH_UP, ...THROTTLE_UP, ...THROTTLE_DOWN,
    ...ROLL_LEFT, ...ROLL_RIGHT, ...RUDDER_LEFT, ...RUDDER_RIGHT,
    ...CONFIRM, ...PAUSE,
  ];

  window.addEventListener('keydown', (event) => {
    if (!tracked.includes(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (CONFIRM.has(event.code) && !event.repeat) actions |= ACTION_CONFIRM;
    else if (PAUSE.has(event.code) && !event.repeat) actions |= ACTION_PAUSE;
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => held.clear());

  function trackMouse(event) {
    mouseX = (event.clientX / window.innerWidth) * 2 - 1;
    mouseY = (event.clientY / window.innerHeight) * 2 - 1;
  }
  target.addEventListener('pointerdown', (event) => {
    actions |= ACTION_CONFIRM;
    mouseEngaged = true;
    trackMouse(event);
  });
  window.addEventListener('pointerup', () => { mouseEngaged = false; });
  window.addEventListener('pointermove', trackMouse);

  const any = (set) => [...set].some((code) => held.has(code)) ? 1 : 0;

  return {
    /** Throttle axis: +1 opening, -1 cutting. */
    throttleAxis() { return any(THROTTLE_UP) - any(THROTTLE_DOWN); },
    /** Pitch input -1..1: +1 is nose up (stick back). */
    pitchAxis() {
      const keys = any(PITCH_UP) - any(PITCH_DOWN);
      if (keys !== 0 || !mouseEngaged) return keys;
      return mouseY < -MOUSE_ZONE ? 1 : mouseY > MOUSE_ZONE ? -1 : 0;
    },
    /** Roll input -1..1: +1 banks right. */
    rollAxis() {
      const keys = any(ROLL_RIGHT) - any(ROLL_LEFT);
      if (keys !== 0 || !mouseEngaged) return keys;
      return mouseX > MOUSE_ZONE ? 1 : mouseX < -MOUSE_ZONE ? -1 : 0;
    },
    /** Rudder -1..1: +1 yaws right. */
    rudderAxis() { return any(RUDDER_RIGHT) - any(RUDDER_LEFT); },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The raw stick state, for drawing the aircraft's animated control surfaces. */
    surfaces() {
      return {
        pitch: this.pitchAxis(),
        roll: this.rollAxis(),
        yaw: this.rudderAxis(),
      };
    },
  };
}
