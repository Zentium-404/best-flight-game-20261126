// Synthesized sound, no files: a WebAudio engine hum whose pitch and volume follow the throttle,
// a wind layer that rises with airspeed, a stall warning beep and one-shot tones for rings,
// impacts and touchdown. Everything is built lazily on the first user gesture (autoplay rules).

export function createAudio() {
  let context = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let windGain = null;
  let windFilter = null;
  let stallOsc = null;
  let stallGain = null;
  let stallOn = false;

  function ensure() {
    if (context) return true;
    try {
      context = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      return false; // no audio available: the game plays silent
    }
    master = context.createGain();
    master.gain.value = 0.5;
    master.connect(context.destination);

    // Engine: two detuned saws through a lowpass, so it hums rather than buzzes.
    engineGain = context.createGain();
    engineGain.gain.value = 0;
    const engineFilter = context.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 320;
    engineGain.connect(engineFilter).connect(master);
    for (const detune of [0, 7]) {
      const osc = context.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      osc.detune.value = detune;
      osc.connect(engineGain);
      osc.start();
      if (detune === 0) engineOsc = osc;
    }

    // Wind: filtered noise, louder and brighter with airspeed.
    const noiseLength = context.sampleRate * 2;
    const noiseBuffer = context.createBuffer(1, noiseLength, context.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let index = 0; index < noiseLength; index += 1) channel[index] = Math.random() * 2 - 1;
    const noise = context.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    windFilter = context.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 400;
    windGain = context.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter).connect(windGain).connect(master);
    noise.start();

    // Stall beeper: a square at 800 Hz, gated by gain.
    stallOsc = context.createOscillator();
    stallOsc.type = 'square';
    stallOsc.frequency.value = 800;
    stallGain = context.createGain();
    stallGain.gain.value = 0;
    stallOsc.connect(stallGain).connect(master);
    stallOsc.start();
    return true;
  }

  /** One short tone. */
  function blip(frequency, duration, type = 'sine', volume = 0.3) {
    if (!ensure()) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
    osc.connect(gain).connect(master);
    osc.start();
    osc.stop(context.currentTime + duration);
  }

  return {
    /** Call on the first user gesture so the context is allowed to start. */
    resume() {
      if (ensure() && context.state === 'suspended') context.resume();
    },

    /** Per-frame update: throttle 0..1, speed m/s, stalling, alive. */
    update(plane) {
      if (!ensure() || context.state !== 'running') return;
      const rpm = plane.fuel > 0 ? 42 + plane.throttle * 68 : 0;
      engineOsc.frequency.setTargetAtTime(rpm, context.currentTime, 0.08);
      engineGain.gain.setTargetAtTime(plane.fuel > 0 ? 0.06 + plane.throttle * 0.14 : 0, context.currentTime, 0.1);
      windFilter.frequency.setTargetAtTime(300 + plane.speed * 9, context.currentTime, 0.1);
      windGain.gain.setTargetAtTime(Math.min(0.12, plane.speed / 95 * 0.12), context.currentTime, 0.1);
      const beeping = plane.stallTimer > 0.4 && Math.floor(performance.now() / 250) % 2 === 0;
      if (beeping !== stallOn) {
        stallOn = beeping;
        stallGain.gain.setTargetAtTime(beeping ? 0.12 : 0, context.currentTime, 0.02);
      }
    },

    ring() { blip(880, 0.18, 'sine', 0.35); blip(1320, 0.22, 'sine', 0.2); },
    scrape() { blip(90, 0.4, 'sawtooth', 0.4); },
    crash() { blip(60, 0.9, 'sawtooth', 0.5); blip(45, 1.2, 'square', 0.3); },
    touchdown() { blip(220, 0.3, 'triangle', 0.3); blip(330, 0.35, 'sine', 0.2); },
    success() { blip(660, 0.2, 'sine', 0.3); blip(880, 0.2, 'sine', 0.3); blip(1100, 0.4, 'sine', 0.3); },
    fail() { blip(220, 0.4, 'square', 0.25); blip(160, 0.6, 'square', 0.25); },
  };
}
