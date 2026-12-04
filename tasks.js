// Four stop tasks. Browser: classic script after logic.js, lines.js, alarm.js.
const Tasks = (() => {
  const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  function requestMotion() {
    const D = typeof DeviceMotionEvent !== "undefined" ? DeviceMotionEvent : null;
    const p = !D ? Promise.resolve("denied")
      : typeof D.requestPermission === "function" ? D.requestPermission().then(r => r === "granted" ? "granted" : "denied", () => "denied")
      : Promise.resolve("granted");
    return p.then(m => { Alarm.setMotion(m); return m; });
  }

  // Preserve the task and reaction bucket when falling back to the regular mood.
  function result(ctx, task, extra, fill) {
    const where = Object.assign({ kind: "task", task }, extra);
    const line = pickSheepLine(LINES, where, ctx.tone, new Date(), Math.random)
      || { kind: "task", task, state: "task", text: "Fine. Done." };
    let text = line.text;
    for (const k in fill) text = text.split("{" + k + "}").join(fill[k]);
    return Object.assign({}, line, { text });
  }

  function reaction(box, ctx, done) {
    const arena = $("div", "tk-arena"), info = $("p", "tk-info", "Tap each circle as fast as you can (1/3)");
    box.append(info, arena);
    const times = []; let timer, t0, keyboard = false;
    const next = () => {
      timer = setTimeout(() => {
        const b = $("button", "tk-target"); b.setAttribute("aria-label", "Tap now");
        b.style.left = "calc(" + Math.random() + " * (100% - 64px))"; b.style.top = "calc(" + Math.random() + " * (100% - 64px))";
        b.addEventListener("click", e => {
          keyboard = e.detail === 0;
          times.push(performance.now() - t0); b.remove();
          if (times.length < 3) { info.textContent = "Tap each circle as fast as you can (" + (times.length + 1) + "/3)"; next(); }
          else { const ms = Math.round(times.reduce((a, b) => a + b) / 3); done(result(ctx, "reaction", { bucket: reactionBucket(ms) }, { ms })); }
        });
        arena.append(b); t0 = performance.now();
        if (keyboard) b.focus();
      }, 500 + Math.random() * 1000);
    };
    next();
    return () => clearTimeout(timer);
  }

  function shake(box, ctx, done, unavailable) {
    const info = $("p", "tk-info", "Shake your phone hard for 20 seconds"), bar = $("div", "tk-bar"), fill = $("div", "tk-fill");
    bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "Shake progress");
    bar.setAttribute("aria-valuemin", 0); bar.setAttribute("aria-valuemax", 20);
    bar.append(fill); box.append(info, bar);
    let secs = 0, last = performance.now(), lastHit = -Infinity, seen = false;
    const on = e => {
      const a = e.accelerationIncludingGravity, now = performance.now(), dt = Math.min(now - last, 100) / 1000; last = now;
      if (!a || typeof a.x !== "number" || typeof a.y !== "number" || typeof a.z !== "number") return;
      seen = true;
      // a shaking phone dips toward 1 g twice per cycle, so a hit within the last 300 ms still counts
      if (Math.hypot(a.x, a.y, a.z) - 9.8 > 12) lastHit = now;
      if (now - lastHit <= 300) secs += dt;
      fill.style.width = Math.min(100, secs / 20 * 100) + "%"; bar.setAttribute("aria-valuenow", secs.toFixed(1));
      if (secs >= 20) done(result(ctx, "shake", {}, {}));
    };
    const timer = setTimeout(() => { if (!seen) unavailable(); }, 3000);
    addEventListener("devicemotion", on);
    return () => { clearTimeout(timer); removeEventListener("devicemotion", on); };
  }

  const FALLBACK_ROAST = "I am awake and I will get up";
  function retype(box, ctx, done) {
    const roast = ctx.roast && normalizeForRetype(ctx.roast) ? ctx.roast : FALLBACK_ROAST, want = normalizeForRetype(roast);
    const q = $("p", "tk-quote", roast), inp = $("textarea"), prog = $("p", "tk-info");
    inp.rows = 3; inp.setAttribute("aria-label", "Retype the roast");
    inp.setAttribute("autocomplete", "off"); inp.setAttribute("autocorrect", "off"); inp.setAttribute("autocapitalize", "off"); inp.spellcheck = false;
    prog.setAttribute("aria-live", "polite");
    const upd = () => {
      const got = normalizeForRetype(inp.value); let n = 0;
      while (n < got.length && got[n] === want[n]) n++;
      prog.textContent = n + " / " + want.length + " characters match";
      if (retypeDone(inp.value, roast)) done(result(ctx, "retype", {}, {}));
    };
    inp.addEventListener("input", upd); upd();
    box.append($("p", "tk-info", "Type this out to prove you're awake"), q, inp, prog);
  }

  function reason(box, ctx, done) {
    const inp = $("input"), go = $("button", "btn", "Done"), hint = $("p", "tk-info");
    inp.setAttribute("aria-label", "Why are you getting up?"); inp.setAttribute("autocomplete", "off"); inp.setAttribute("autocorrect", "off");
    hint.setAttribute("aria-live", "polite");
    const n = () => inp.value.replace(/\s/g, "").length, ok = () => n() >= 10;
    const upd = () => { go.disabled = !ok(); hint.textContent = ok() ? "Good enough." : n() + " / 10 characters minimum"; };
    const submit = () => { if (ok()) done(result(ctx, "reason", {}, { reason: inp.value.trim() })); };
    inp.addEventListener("input", upd); go.addEventListener("click", submit);
    inp.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
    upd();
    box.append($("p", "tk-info", "Why are you getting up?"), inp, hint, go);
  }

  const impl = { reaction, shake, retype, reason };
  let cleanup = null;
  function cancel() {
    if (cleanup) cleanup();
    cleanup = null;
  }
  // run(name, container, ctx): ctx = { roast, onDone(line), onUnavailable?() }.
  // onUnavailable fires (after cleanup, and after Alarm.setMotion("denied")) when shake gets no usable devicemotion within 3 s; the app should switch tasks.
  function run(name, container, ctx) {
    cancel();
    container.textContent = "";
    const box = $("div", "tk"); container.append(box);
    let finished = false;
    const end = () => { finished = true; cancel(); };
    cleanup = impl[name](box, ctx, line => { if (!finished) { end(); ctx.onDone(line); } }, () => {
      if (finished) return; end(); Alarm.setMotion("denied"); if (ctx.onUnavailable) ctx.onUnavailable();
    }) || null;
  }

  return { requestMotion, run, cancel };
})();
