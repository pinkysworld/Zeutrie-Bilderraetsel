/* Kleine Klangeffekte, live per Web Audio erzeugt (keine Audiodateien nötig). */
const AudioFX = (() => {
  let ctx = null;
  let enabled = true;

  function context() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, { type = 'sine', gain = 0.12, slideTo = 0, delay = 0 } = {}) {
    if (!enabled) return;
    const c = context();
    if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  let lastPlop = 0;
  return {
    /** Muss einmal durch einen Klick/Tastendruck ausgelöst werden (Browser-Regel). */
    unlock() { if (enabled) context(); },
    setEnabled(on) { enabled = !!on; if (on) context(); },
    get enabled() { return enabled; },
    /** weiches „Plopp“, wenn eine Kachel fällt */
    plop() {
      const now = performance.now();
      if (now - lastPlop < 60) return;
      lastPlop = now;
      tone(300 + Math.random() * 60, 0.09, { type: 'triangle', gain: 0.08, slideTo: 130 });
    },
    /** leises Ticken in den letzten Sekunden */
    tick() { tone(1150, 0.035, { type: 'square', gain: 0.025 }); },
    /** „Stopp!“ beim Anhalten */
    stop() {
      tone(660, 0.12, { type: 'sawtooth', gain: 0.05 });
      tone(440, 0.22, { type: 'sawtooth', gain: 0.05, delay: 0.11 });
    },
    /** heller Akkord bei der Lösung */
    fanfare() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.7, { type: 'triangle', gain: 0.07, delay: i * 0.08 }));
    },
    /** kurzer Ton bei Punktevergabe */
    point() {
      tone(880, 0.1, { type: 'sine', gain: 0.1 });
      tone(1320, 0.18, { type: 'sine', gain: 0.1, delay: 0.09 });
    },
  };
})();
