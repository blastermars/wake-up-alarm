// Alarm engine: browser side effects only (audio, wake lock, vibration, storage). Timing rules live in logic.js.
const Alarm = (() => {
  let storageOk = true, ctx = null, lock = null, motion = "unknown", src = null, preview = null, buzz = null;
  const mem = {}; // mirror so a broken localStorage still rings for this page's lifetime
  const get = k => { try { const v = localStorage.getItem(k); return storageOk || !(k in mem) ? v : mem[k]; } catch (e) { storageOk = false; return k in mem ? mem[k] : null; } };
  const set = (k, v) => {
    mem[k] = String(v);
    try { localStorage.setItem(k, mem[k]); return true; }
    catch (e) { storageOk = false; return false; }
  };
  const ringAt = () => Number(get("ringAt")) || 0;
  const paused = () => get("ringAt") === "0";
  const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : undefined;
  // Chrome blocks (and logs an error for) vibrate before the first tap.
  const canBuzz = () => typeof navigator !== "undefined" && !!navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive);

  function audio() {
    // iOS: "playback" rings through the silent switch.
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    try { if (!ctx && AC) ctx = new AC(); } catch (e) {}
    return ctx;
  }

  async function requestLock() {
    if (!ringAt() || (lock && !lock.released)) return;
    try {
      const requested = await navigator.wakeLock.request("screen");
      if (!ringAt() || (lock && !lock.released)) await requested.release();
      else lock = requested;
    } catch (e) {}
  }

  async function unlock() {
    const locked = requestLock(); // first, still inside the tap: a pending resume() must not delay it
    try {
      if (audio()) {
        const s = ctx.createBufferSource(); // 1 silent frame: iOS only unlocks after something plays
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination); s.start();
        await ctx.resume();
      }
    } catch (e) {}
    await locked;
  }

  function arm(hhmm) {
    // Persist first: resume() can stay pending forever outside a user gesture.
    set("ringAt", nextRingAt(new Date(), hhmm));
    set("snoozes", 0);
    return unlock();
  }

  function tick(now) {
    if (!ringAt()) return "wait"; // never armed: nothing to ring or miss
    const r = checkRing(now.getTime(), ringAt());
    const hhmm = get("alarmHHMM");
    if (r === "missed" && hhmm) { set("ringAt", nextRingAfterStop(now, hhmm)); set("snoozes", 0); }
    return r;
  }

  // [start in seconds, voice, pitch, length in seconds]
  const presets = {
    sheep: [[0, "baa", 215, .71], [.82, "bell", 562, .44]],
    cowbell: [[0, "bell", 552, .37], [.43, "bell", 628, .44]],
    baa: [[0, "baa", 183, .84]],
    flock: [[0, "baa", 200, .56], [.28, "baa", 256, .55], [.73, "baa", 222, .68]],
    chime: [[0, "chime", 523.25, .48], [.20, "chime", 659.25, .48], [.40, "chime", 783.99, .68]],
    classic: [[0, "beep", 880, .19], [.28, "beep", 880, .19], [.56, "beep", 988, .23]],
  };
  const validSound = name => Object.hasOwn(presets, name) ? name : "classic";
  const sound = () => validSound(get("alarmSound"));
  const setSound = name => set("alarmSound", validSound(name));

  function voiceSample(voice, pitch, t, length) {
    const cycle = Math.PI * 2, phase = cycle * pitch * t;
    if (voice === "baa") {
      const glide = phase * (1.09 - .2 * t / length) + .85 * Math.sin(cycle * 6.2 * t);
      const tremolo = .78 + .22 * Math.sin(cycle * 11 * t);
      return tremolo * (.51 * Math.sin(glide) + .21 * Math.sin(2 * glide) + .16 * Math.sin(3 * glide) + .08 * Math.sin(5 * glide));
    }
    if (voice === "bell") return Math.exp(-9 * t) * (.5 * Math.sin(phase) + .27 * Math.sin(1.49 * phase) + .15 * Math.sin(2.46 * phase));
    if (voice === "chime") return Math.exp(-5 * t) * (.54 * Math.sin(phase) + .16 * Math.sin(2.76 * phase));
    return .65 * Math.sin(phase) + .21 * Math.sin(3 * phase) + .09 * Math.sin(5 * phase);
  }

  function soundBuffer(name, loop) {
    const notes = presets[name], rate = ctx.sampleRate;
    const end = Math.max(...notes.map(([start, , , length]) => start + length));
    const buf = ctx.createBuffer(1, Math.ceil((end + (loop ? .25 : .08)) * rate), rate);
    const data = buf.getChannelData(0);
    for (const [start, voice, pitch, length] of notes) {
      const first = Math.round(start * rate), fadeIn = voice === "baa" ? .035 : .008;
      for (let i = 0; i < Math.floor(length * rate); i++) {
        const t = i / rate;
        const envelope = Math.min(1, t / fadeIn, (length - t) / .035);
        data[first + i] += envelope * voiceSample(voice, pitch, t, length);
      }
    }
    let peak = 0;
    for (const sample of data) peak = Math.max(peak, Math.abs(sample));
    if (loop && peak > 0) {
      // Boost quieter presets and gently compress peaks for a louder, clean alarm.
      const scale = 1.55 / peak, ceiling = .98 / Math.tanh(1.55);
      for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i] * scale) * ceiling;
    } else if (peak > 1) for (let i = 0; i < data.length; i++) data[i] /= peak;
    return buf;
  }

  // Ring promptly at a strong level. Preview samples stay at their requested fixed volume.
  function tone(name, from, loop) {
    ctx.resume();
    const t = ctx.currentTime, vol = ctx.createGain(), s = ctx.createBufferSource();
    vol.gain.setValueAtTime(from, t);
    if (loop) vol.gain.linearRampToValueAtTime(1, t + .6);
    s.buffer = soundBuffer(name, loop); s.loop = loop;
    s.connect(vol).connect(ctx.destination);
    s.start(t);
    return s;
  }

  function stopPreview() {
    if (preview) { try { preview.stop(); } catch (e) {} preview = null; }
  }

  function beep(name = sound(), volume = 1, onEnded) {
    if (src) return false;
    stopPreview();
    try {
      if (!audio()) return false;
      const s = tone(validSound(name), volume, false);
      preview = s;
      s.onended = () => {
        s.disconnect();
        if (preview !== s) return;
        preview = null;
        onEnded?.();
      };
      return true;
    } catch (e) { return false; }
  }

  function startRinging() {
    stopSound();
    try { if (audio()) src = tone(sound(), .85, true); } catch (e) {}
    if (canBuzz()) {
      navigator.vibrate([400, 200]);
      buzz = setInterval(() => navigator.vibrate([400, 200]), 600);
    }
  }

  function stopSound() {
    stopPreview();
    if (src) { try { src.stop(); src.disconnect(); } catch (e) {} src = null; }
    if (buzz) { clearInterval(buzz); buzz = null; }
    if (canBuzz()) navigator.vibrate(0);
  }

  function snooze(now) {
    const n = snoozes() + 1;
    set("ringAt", now.getTime() + 5 * 60000);
    set("snoozes", n);
    stopSound();
    return n;
  }

  function stop(now, hhmm) {
    set("ringAt", nextRingAfterStop(now, hhmm));
    set("snoozes", 0);
    stopSound();
  }

  function pause() {
    set("ringAt", 0);
    set("snoozes", 0);
    stopSound();
    if (lock && !lock.released) lock.release().catch(() => {});
    lock = null;
  }

  function skip(hhmm) {
    const due = ringAt();
    if (!due || !hhmm) return false;
    set("ringAt", nextRingAfterSkip(due, hhmm));
    set("snoozes", 0);
    return true;
  }

  function snoozes() { return Number(get("snoozes")) || 0; }

  function env() {
    return {
      audioUnlocked: !!ctx && ctx.state === "running",
      wakeLock: !!lock && !lock.released,
      motion,
      alarmSet: !!get("alarmHHMM"),
      storage: storageOk, // last, so the read above can flip it
    };
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && ringAt()) requestLock();
    });
    if (ringAt()) requestLock(); // after a reload: retry without waiting for a tap
  }

  return { arm, ringAt, paused, pause, skip, unlock, beep, sound, setSound, stopPreview, tick, startRinging, stopSound, snooze, stop, snoozes, env, setMotion: m => { motion = m; } };
})();

if (typeof module !== "undefined") module.exports = { Alarm };
