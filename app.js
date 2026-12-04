// Screen wiring. Browser: classic script, last (after countdown, logic, lines, alarm, tasks).
const KEY = "alarmHHMM";
const SHEEP_FORMAT = "webp"; // "svg" is the fallback art; sw.js has its own copy, keep them equal (test.js checks)
const $ = id => document.getElementById(id);
const load = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
let storageBroken = false, memAlarm = null; // memAlarm: the alarm time when the browser won't store it
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { storageBroken = true; } };
const curAlarm = () => memAlarm || load(KEY); // memAlarm wins: a failed setItem can leave an old value readable
const ringAt = Alarm.ringAt;

// Plain "what to do", only where the warn line doesn't already say it (the others name the fix themselves).
const DO = {
  motion: "The alarm still rings. To get the shake task back, allow Motion & Orientation access for this site.",
};

function sheepSrc(state, animated) {
  return "img/sheep/" + state + (SHEEP_FORMAT === "svg" ? ".svg" : (animated ? "" : "-still") + ".webp");
}

const opened = Date.now();
let lastTouch = Date.now(), mode = "", ringState = "ringing", mainLine = null, ringText = "", missed = false, motionAsked = false, taskRun = 0;
let tone = load("sheepTone"), previewTone = false;
const POKE_COOLDOWN = 8000;
let lastPokeAt = 0, pokeCount = 0, pokeLine = null;
const HILL_BURST = 5000;
let rushUntil = 0, rushLine = null;
let stumblePending = false, stumbleUntil = 0, stumbleLine = null;
let hayUntil = 0, hayLine = null;
const moodPicker = $("sheepTone");
const savedMood = [...moodPicker.querySelectorAll("input")].find(option => option.value === tone);
if (savedMood) savedMood.checked = true;
else tone = "mix";
for (const pose of moodPicker.querySelectorAll("[data-pose]")) setSheep(pose, pose.dataset.pose, true);
setSheep($("brandSheep"), "task", true);
setSheep($("trailSheep"), "tier1", true);
const warnLines = {}; // one line per warn type per page load, so the banner doesn't flicker

// The sheep was already a few hundred jumps in when you armed it, then jumps once every 9 s (about 1,500 after 3 hours).
function sheepCount() {
  const start = Number(load("armedAt")) || opened;
  return (300 + Math.floor(Math.max(0, Date.now() - start) / 9000)).toLocaleString("en-US");
}
const fill = t => t.split("{sheep}").join(sheepCount());
// Re-arming the same evening keeps counting; a new night (or Done after stopping) starts a fresh count.
const startCount = fresh => { if (fresh || !(Date.now() - Number(load("armedAt")) < 16 * 3600000)) save("armedAt", Date.now()); };

// Last id per kind survives a reload, so a reload never repeats the previous line.
function say(where, mood) {
  const k = "lastLine-" + where.kind;
  const now = new Date(), last = load(k);
  const line = mood === undefined ? pickLine(LINES, where, now, Math.random, last)
    : pickSheepLine(LINES, where, mood, now, Math.random, last);
  const l = line || { id: "", text: "", state: "cantring" };
  save(k, l.id);
  return l;
}

function refreshSheep() {
  previewTone = !curAlarm();
  lastTouch = Date.now();
  mainLine = null;
  render();
}

moodPicker.onchange = event => {
  tone = event.target.value;
  save("sheepTone", tone);
  pokeCount = 0; pokeLine = null;
  refreshSheep();
};
let sheepNudge;
$("giveHay").onclick = () => {
  const now = Date.now();
  if (now < hayUntil) return;
  hayUntil = now + 4500;
  hayLine = say({ kind: "hay" });
  lastTouch = now;
  render();
  if (!reducedMotion.matches) {
    const button = $("giveHay").getBoundingClientRect(), bundle = $("hayBundle");
    const target = bundle.getBoundingClientRect();
    const x = button.left + (button.width - target.width) / 2 - target.left;
    const y = button.top + (button.height - target.height) / 2 - target.top;
    bundle.animate([
      { transform: `translate(${x}px, ${y}px) rotate(-30deg) scale(.65)`, opacity: 1 },
      { transform: `translate(${x * .42}px, ${y * .42 - 54}px) rotate(18deg)`, opacity: 1, offset: .48 },
      { transform: "translate(0) rotate(-8deg)", opacity: 1, offset: .75 },
      { transform: "translate(0) scale(.24)", opacity: 0 },
    ], { duration: 840, easing: "ease-out" });
  }
};
$("pokeSheep").onclick = () => {
  const now = Date.now();
  if (now - lastPokeAt >= POKE_COOLDOWN) pokeCount = 0;
  lastTouch = lastPokeAt = now;
  hayUntil = 0;
  pokeCount++;
  if (pokeCount < 3) refreshSheep();
  else {
    pokeLine = say({ kind: "poke", level: pokeCount < 6 ? 1 : 2 });
    render();
  }
  if (reducedMotion.matches || pastureState === "tier4") return;
  sheepNudge?.cancel();
  sheepNudge = ($("sheepFrames").hidden ? $("sheep") : $("sheepFrames")).animate(
    [{ transform: "translateY(0)" }, { transform: "translateY(-9px)" }, { transform: "translateY(0)" }],
    { duration: 300, easing: "ease-out" },
  );
};

const hillControl = $("spinHill");
let hillStart;
function spinHill() {
  if (mode || demo.open || panel.open) return;
  const now = Date.now();
  if (now >= rushUntil) {
    rushLine = say({ kind: "spin" }, tone);
    stumblePending = true;
  }
  lastTouch = now;
  hayUntil = 0;
  rushUntil = now + HILL_BURST;
  render();
}
hillControl.onclick = spinHill;
hillControl.onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0) return;
  hillStart = e.clientX;
  hillControl.setPointerCapture(e.pointerId);
};
hillControl.onpointerup = e => {
  if (e.isPrimary && hillStart !== undefined && Math.abs(e.clientX - hillStart) >= 18) spinHill();
  hillStart = undefined;
};
hillControl.onpointercancel = () => { hillStart = undefined; };

function fmt12(d) {
  const h = d.getHours() % 12 || 12, p = n => String(n).padStart(2, "0");
  return h + ":" + p(d.getMinutes()) + (d.getHours() < 12 ? " AM" : " PM");
}
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; }; // no re-announce in the live banner
function setSheep(img, state, still) {
  const src = sheepSrc(state, !still);
  if (img.getAttribute("src") !== src) img.src = src;
}

function setPasture(pasture, state, still) {
  const jumping = state === "tier1" || state === "tier2";
  pasture.dataset.sheepState = state;
  pasture.dataset.moving = jumping && !still;
}

const pastureStage = $("sheepStage"), sheepImage = $("sheep"), sheepCanvas = $("sheepFrames");
const pageTheme = document.querySelector('meta[name="theme-color"]');
let litMinute;
function lightPasture(now) {
  const minute = Math.floor(now.getTime() / 60000);
  if (minute === litMinute) return;
  litMinute = minute;
  const { night, position, elevation } = pastureLight(now);
  const root = document.documentElement;
  root.dataset.light = night ? "night" : "day";
  pageTheme.content = night ? "#121212" : "#fffdf7";
  pastureStage.style.setProperty("--light-x", position.toFixed(3));
  pastureStage.style.setProperty("--light-height", elevation.toFixed(3));
}
const sheepContext = SHEEP_FORMAT === "webp" ? sheepCanvas.getContext("2d") : null;
const jumps = { tier1: { frames: 48, cycle: 2000 }, tier2: { frames: 64, cycle: 8000 / 3 } };
if (sheepContext) {
  for (const [state, jump] of Object.entries(jumps)) {
    jump.atlas = new Image();
    jump.atlas.src = "img/sheep/" + state + "-frames.webp";
  }
}
let pastureFrame, pastureTime, pastureState, lastPaintedState, lastPaintedFrame;
let jumpPhase = 0, jumpSpeed = 1, jumpOpacity = 0;
let pendingSheepSrc, outgoingPose;
const blendDuration = 270;

function fadeOldPose(layer) {
  if (reducedMotion.matches || Number(layer.style.opacity || 1) < .05) return;
  const bounds = layer.getBoundingClientRect(), scene = pastureStage.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const old = layer.cloneNode(false);
  old.removeAttribute("id");
  old.className = "sheep-outgoing";
  Object.assign(old.style, {
    left: bounds.left - scene.left + "px", top: bounds.top - scene.top + "px",
    width: bounds.width + "px", height: bounds.height + "px",
  });
  if (layer === sheepCanvas) old.getContext("2d").drawImage(layer, 0, 0);
  outgoingPose?.remove();
  outgoingPose = old;
  layer.after(old);
  old.animate([{ opacity: Number(layer.style.opacity || 1) }, { opacity: 0 }], {
    duration: blendDuration, easing: "ease-in-out", fill: "forwards",
  }).onfinish = () => old.remove();
}

function setHomeImage(state, still) {
  const src = sheepSrc(state, !still);
  if (sheepImage.getAttribute("src") === src) {
    pendingSheepSrc = undefined;
    return true;
  }
  if (pendingSheepSrc !== src) {
    pendingSheepSrc = src;
    const next = new Image();
    next.src = src;
    const show = () => {
      if (pendingSheepSrc !== src) return;
      fadeOldPose(sheepImage);
      sheepImage.toggleAttribute("data-resting", state === "tier4");
      setSheep(sheepImage, state, still);
      pendingSheepSrc = undefined;
    };
    if (next.complete && next.naturalWidth) show();
    else next.onload = show;
  }
  return sheepImage.getAttribute("src") === src;
}

function updatePasture(state, still) {
  pastureState = state;
  if (pastureFrame !== undefined) return;
  // A visible Home keeps one clock for the sheep, fences, grass, and shadow.
  if (sheepContext && !still && !$("homeView").hidden && !mode && !document.hidden) {
    pastureFrame = requestAnimationFrame(paintPasture);
  } else {
    if (setHomeImage(state, still) || reducedMotion.matches) {
      if (!sheepCanvas.hidden) fadeOldPose(sheepCanvas);
      sheepCanvas.hidden = true;
      sheepImage.style.opacity = "";
      jumpOpacity = 0;
    }
    setPasture(pastureStage, state, still);
  }
}

function paintPasture(now) {
  pastureFrame = undefined;
  if (reducedMotion.matches || $("homeView").hidden || mode || document.hidden || Date.now() - lastTouch > 60000) {
    pastureTime = undefined;
    updatePasture(pastureState, true);
    return;
  }
  const elapsed = Math.min(50, now - (pastureTime ?? now));
  pastureTime = now;
  const sprinting = Date.now() < rushUntil;
  jumpSpeed += ((sprinting ? 2.35 : 1) - jumpSpeed) * (1 - Math.exp(-elapsed / 150));
  const jumping = Object.hasOwn(jumps, pastureState);
  const blend = jumping || sprinting || jumpSpeed > 1.08;
  const state = jumping ? pastureState : "tier2";
  const jump = jumps[state];
  let landedAwkwardly = false;
  if (!jump.atlas.naturalWidth) {
    setHomeImage(pastureState, false);
    setPasture(pastureStage, pastureState, false);
  } else {
    const imageReady = jumping || setHomeImage(pastureState, false);
    if (blend || imageReady) jumpOpacity = Math.min(1, Math.max(0, jumpOpacity + (blend ? 1 : -1) * elapsed / blendDuration));
    sheepCanvas.hidden = jumpOpacity === 0;
    sheepCanvas.style.opacity = jumpOpacity;
    sheepImage.style.opacity = 1 - jumpOpacity;
    if (sheepCanvas.hidden) {
      setPasture(pastureStage, pastureState, true);
      pastureStage.style.setProperty("--airborne", "0");
      pastureStage.style.setProperty("--grass-press", "1");
      if (!blend) {
        pastureTime = undefined;
        return;
      }
    } else {
      if (lastPaintedState && lastPaintedState !== state && jumpOpacity > .5) fadeOldPose(sheepCanvas);
      setPasture(pastureStage, state, false);
      const previousPhase = jumpPhase % 1;
      jumpPhase = (jumpPhase + elapsed * jumpSpeed / jump.cycle) % 4;
      const phase = jumpPhase % 1;
      const landing = state === "tier1" ? .75 : .78;
      landedAwkwardly = sprinting && stumblePending && jumpSpeed > 1.9 && previousPhase < landing && phase >= landing;
      const frame = Math.floor(phase * jump.frames);
      if (state !== lastPaintedState || frame !== lastPaintedFrame) {
        const size = sheepCanvas.width, columns = jump.atlas.naturalWidth / size;
        sheepContext.clearRect(0, 0, size, size);
        sheepContext.drawImage(jump.atlas, frame % columns * size, Math.floor(frame / columns) * size, size, size, 0, 0, size, size);
        lastPaintedState = state;
        lastPaintedFrame = frame;
      }
      pastureStage.dataset.frameClock = "";
      pastureStage.style.setProperty("--wheel-travel", jumpPhase * 90 + "deg");
      pastureStage.style.setProperty("--airborne", Math.max(0, 1 - Math.abs(phase - .48) / .28));
      pastureStage.style.setProperty("--grass-press", 1 - .17 * Math.max(0, 1 - Math.abs(phase - .79) / .09));
    }
  }
  pastureFrame = requestAnimationFrame(paintPasture);
  if (landedAwkwardly) {
    stumblePending = false;
    stumbleUntil = Date.now() + 2400;
    stumbleLine = say({ kind: "stumble" }, tone);
    sheepCanvas.animate([
      { transform: "none" },
      { transform: "translate(9px, 6px) rotate(16deg) scaleY(.89)", offset: .32 },
      { transform: "translate(-5px, -2px) rotate(-9deg)", offset: .63 },
      { transform: "none" },
    ], { duration: 520, easing: "ease-out" });
    render();
  }
}

const demo = $("demo");
const panel = $("panel");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const screens = [...document.querySelectorAll("[data-view]")];
const destinations = [...$("appNav").querySelectorAll("[data-destination]")];
const soundOptions = [...$("alarmSound").querySelectorAll("input")];
const soundName = value => soundOptions.find(option => option.value === value).labels[0].querySelector("strong").textContent;
const selectedSound = () => soundOptions.find(option => option.checked).value;
let wakeStartedAt = 0;
let wakeHistory = readWakeHistory();
let alarmEvents = readAlarmEvents();

function readAlarmEvents() {
  try {
    const records = JSON.parse(load("alarmEvents"));
    return Array.isArray(records) ? records.filter(record => record && Number.isFinite(record.at) && ["snooze", "missed"].includes(record.type)) : [];
  } catch (e) { return []; }
}

function recordAlarmEvent(type, at) {
  const latest = new Map([...alarmEvents, ...readAlarmEvents(), { type, at }].map(event => [event.type + ":" + event.at, event]));
  alarmEvents = [...latest.values()].sort((a, b) => b.at - a.at).slice(0, 180);
  try { localStorage.setItem("alarmEvents", JSON.stringify(alarmEvents)); } catch (e) {}
  if (!$("insightsView").hidden) renderInsights();
}

function readWakeHistory() {
  try {
    const records = JSON.parse(load("wakeHistory"));
    return Array.isArray(records) ? records.filter(record => record &&
      Number.isFinite(record.due) && Number.isFinite(record.at) && Number.isFinite(record.ms) && record.ms >= 0) : [];
  } catch (e) { return []; }
}

function recordWake(due) {
  if (!due) return;
  const records = new Map([...wakeHistory, ...readWakeHistory()].map(record => [record.due, record]));
  if (!records.has(due)) records.set(due, { due, at: Date.now(), ms: Math.max(0, performance.now() - wakeStartedAt) });
  wakeHistory = [...records.values()].sort((a, b) => b.at - a.at);
  try { localStorage.setItem("wakeHistory", JSON.stringify(wakeHistory)); } catch (e) {}
  renderStreak(new Date(), true);
}

let streakDate;
function renderStreak(now, force = false) {
  const date = now.toDateString();
  if (!force && date === streakDate) return;
  streakDate = date;
  const { length, week } = wakeStreak(wakeHistory.map(record => record.at), now);
  setText($("streakCount"), length + (length === 1 ? " day" : " days"));
  setText($("streakHint"), length ? "Earn a checkmark each day you finish a wake-up mission." : "Finish a mission when your alarm rings to earn your first checkmark.");
  const stamps = week.map(({ date, done }, index) => {
    const day = document.createElement("li");
    const stamp = document.createElement("span");
    const face = document.createElement("img");
    const number = document.createElement("span");
    const label = document.createElement("span");
    const today = index === week.length - 1;
    day.dataset.done = String(done);
    if (today) day.setAttribute("aria-current", "date");
    day.setAttribute("aria-label", date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) + (done ? ", mission completed" : ", no mission completed"));
    stamp.className = "streak-stamp";
    face.alt = "";
    setSheep(face, "task", true);
    number.textContent = done ? "✓" : date.getDate();
    number.className = "streak-date";
    stamp.append(face, number);
    stamp.setAttribute("aria-hidden", "true");
    label.textContent = today ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" });
    label.setAttribute("aria-hidden", "true");
    day.append(label, stamp);
    return day;
  });
  $("streakWeek").replaceChildren(...stamps);
}

function durationText(ms) {
  const sec = Math.max(1, Math.round(ms / 1000));
  return sec < 60 ? sec + "s" : Math.floor(sec / 60) + "m " + sec % 60 + "s";
}

function renderInsights() {
  const hasActivity = wakeHistory.length > 0 || alarmEvents.length > 0;
  $("insightsEmpty").hidden = hasActivity;
  $("insightsData").hidden = !hasActivity;
  if (!hasActivity) return;
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    return { date, wakes: wakeHistory.filter(record => record.at >= date.getTime() && record.at < end.getTime()) };
  });
  const recent = days.flatMap(day => day.wakes);
  const top = Math.max(1, ...days.map(day => day.wakes.length));
  setText($("weekSummary"), recent.length + (recent.length === 1 ? " challenge" : " challenges"));
  setText($("weekAverage"), recent.length
    ? "Time to finish after the last ring: " + durationText(recent.reduce((sum, record) => sum + record.ms, 0) / recent.length) + " average"
    : "No challenges completed in the last 7 days.");
  const events = alarmEvents.filter(event => event.at >= days[0].date.getTime() && event.at <= now.getTime());
  setText($("weekAlarmEvents"), events.filter(event => event.type === "snooze").length + " snoozes · " + events.filter(event => event.type === "missed").length + " missed alarms");
  const bars = days.map(({ date, wakes }) => {
    const item = document.createElement("li"), bar = document.createElement("span");
    const label = document.createElement("span"), count = document.createElement("strong");
    item.setAttribute("aria-label", date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) + ": " + wakes.length);
    bar.className = "week-bar";
    bar.style.setProperty("--bar-fill", wakes.length / top * 100 + "%");
    count.textContent = wakes.length;
    label.textContent = date.toLocaleDateString(undefined, { weekday: "short" });
    item.append(count, bar, label);
    return item;
  });
  $("insightsWeek").replaceChildren(...bars);
  const rows = wakeHistory.slice(0, 5).map(record => {
    const item = document.createElement("li"), when = document.createElement("time"), elapsed = document.createElement("strong");
    const date = new Date(record.at);
    when.dateTime = date.toISOString();
    when.textContent = date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    elapsed.textContent = durationText(record.ms);
    item.append(when, elapsed);
    return item;
  });
  $("insightsRecent").replaceChildren(...rows);
  $("recentEmpty").hidden = rows.length > 0;
}

function showScreen(moveFocus = false) {
  const route = location.hash.slice(1);
  const missions = route === "missions";
  const screen = screens.find(entry => entry.dataset.view === (missions ? "settings" : route)) || screens[0];
  for (const entry of screens) entry.hidden = entry !== screen;
  for (const link of destinations) {
    if (link.dataset.destination === screen.dataset.view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const slot = screen.dataset.view === "alarm" ? $("alarmsSlot") : $("homeAlarmSlot");
  if ($("alarmSurface").parentElement !== slot) slot.append($("alarmSurface"));
  setText($("currentSound"), soundName(Alarm.sound()));
  if (screen.dataset.view === "settings") focusMissionCard(missionOptions.findIndex(option => option.value === missionChoice));
  if (screen.dataset.view === "insights") renderInsights();
  if ((moveFocus || missions) && !mode) {
    if (missions) $("missionsHeading").focus();
    else {
      window.scrollTo(0, 0);
      $(screen.getAttribute("aria-labelledby")).focus({ preventScroll: true });
    }
  }
}

const demoStages = {
  evening: { state: "tier1", title: "8h left", line: "You could wake up a functioning adult. Wild idea, I know.", next: "Jump to 2:47 AM" },
  late: { state: "tier3", title: "3h 13m left", line: "You’ve got 3 hours and 13 minutes. I’m logging this as overtime.", next: "Preview the wake-up" },
  reaction: { state: "task", title: "6:00 AM", line: "Tap three targets to finish the demo." },
  done: { state: "stopped", title: "You're up. I'm off the clock.", next: "Done" },
  practice: { state: "task", title: "Practice mission" },
  practiced: { state: "stopped", title: "Mission complete", next: "Done" },
};
let demoStage, practiceRun = 0;
function showDemoStage(stage, result, missionTitle) {
  const { state, title, line, next } = demoStages[stage];
  demoStage = stage;
  demo.dataset.stage = stage;
  setSheep($("demoSheep"), state, reducedMotion.matches);
  setPasture($("demoStage"), state, reducedMotion.matches);
  setText($("demoTitle"), missionTitle || title);
  setText($("demoLine"), result || line || "");
  $("demoTask").hidden = stage !== "reaction" && stage !== "practice";
  $("demoTask").textContent = "";
  $("demoNext").hidden = !next;
  setText($("demoNext"), next || "");
  $("demoTitle").focus();
}

function openDemo() {
  if (mode === "ring" || mode === "task" || demo.open) return;
  setText($("demoLabel"), "Alarm demo");
  setText($("closeDemo"), "Exit demo");
  demo.showModal();
  showDemoStage("evening");
}

function closeDemo() {
  if (!demo.open) return;
  practiceRun++;
  if (demoStage === "reaction" || demoStage === "practice") Tasks.cancel();
  demo.close();
}

$("tryDemo").onclick = openDemo;
$("insightsDemo").onclick = openDemo;
$("closeDemo").onclick = closeDemo;
demo.oncancel = e => { e.preventDefault(); closeDemo(); };
$("demoNext").onclick = () => {
  if (demoStage === "evening") showDemoStage("late");
  else if (demoStage === "late") {
    showDemoStage("reaction");
    Tasks.run("reaction", $("demoTask"), {
      tone,
      onDone: line => showDemoStage("done", line.text),
    });
  } else closeDemo();
};

function overlay(m, state, line, info) {
  mode = m; ringState = state; $("ring").hidden = false;
  $("home").inert = true;
  setText($("ringLine"), line); setText($("ringInfo"), info);
  $("ringLine").hidden = !line; $("ringInfo").hidden = !info;
  $("ringBtns").hidden = m !== "ring" && m !== "task"; $("stop").hidden = m !== "ring"; $("task").hidden = m !== "task"; $("done").hidden = m !== "stopped";
  setSheep($("ringSheep"), state, false);
}

function ring() {
  rushUntil = 0;
  closeDemo();
  closeAlarmSettings();
  wakeStartedAt = performance.now();
  missed = false;
  ringText = fill(say({ kind: "ring" }, tone).text);
  overlay("ring", "ringing", ringText, "It's " + fmt12(new Date()) + ". Up."); // sets mode first
  Alarm.startRinging(); // once per ring: it restarts the volume ramp
  $("stop").focus();
}

const shortLeft = m => [m >= 60 && Math.floor(m / 60) + "h", (m % 60 || m < 60) && m % 60 + "m"].filter(Boolean).join(" "); // "7h 40m", "8h", "5m"
const TASK_NAMES = { reaction: "Reaction test", shake: "Shake it", retype: "Retype this", reason: "Your reason" };
let missionChoice = load("wakeMission");
if (!Object.hasOwn(TASK_NAMES, missionChoice)) missionChoice = "auto";
const missionRail = $("missionRail");
const missionOptions = [
  { value: "auto", name: "Surprise", detail: "Random mission each alarm." },
  ...[...$("missionPractice").querySelectorAll("[data-mission]")].map(button => ({
    value: button.dataset.mission, name: button.querySelector("strong").textContent,
    detail: button.lastElementChild.textContent, icon: button.firstElementChild.cloneNode(true),
  })),
];
const missionCards = missionOptions.map(({ value, name, detail, icon }) => {
  const card = document.createElement("label"), radio = document.createElement("input");
  const face = document.createElement("span"), title = document.createElement("strong"), copy = document.createElement("span");
  card.className = "tile-option mission-card";
  radio.type = "radio";
  radio.name = "wake-mission";
  radio.value = value;
  radio.checked = value === missionChoice;
  face.className = "mission-card-face";
  title.textContent = name;
  copy.textContent = value === "shake" ? "Requires motion access." : detail;
  if (!icon) {
    icon = document.createElement("span");
    icon.className = "mission-icon mission-auto-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "⟳";
  }
  face.append(icon, title, copy);
  card.append(radio, face);
  missionRail.append(card);
  return card;
});
function paintMissionWheel(faces, center, step) {
  faces.forEach((face, index) => {
    const offset = index - center;
    const angle = Math.max(-1.48, Math.min(1.48, offset * .8));
    const curve = Math.sin(angle) * step * 1.1;
    const scale = 1 - (1 - Math.cos(angle)) * .84;
    face.style.transform = `translateY(${curve - offset * step}px) rotateX(${angle}rad) scale(${scale})`;
    face.style.opacity = Math.abs(offset) > 1.85 ? "0" : String(1 - (1 - Math.cos(angle)) * .95);
    face.style.zIndex = String(Math.round(scale * 10));
  });
}
const missionFaces = missionCards.map(card => card.lastElementChild);
let pointedMission = missionChoice;
function paintMissionRail() {
  const step = missionCards[1].offsetTop - missionCards[0].offsetTop;
  if (step <= 0) return;
  const center = Math.max(0, Math.min(missionCards.length - 1, missionRail.scrollTop / step));
  paintMissionWheel(missionFaces, center, step);
  if ($("missionSpinWindow").hidden) showPointedMission(missionOptions[Math.round(center)].value);
}
missionRail.onscroll = paintMissionRail;

function scrollMissionCard(card, animate = false) {
  missionRail.scrollTo({ top: card.offsetTop - missionCards[0].offsetTop, behavior: animate && !reducedMotion.matches ? "smooth" : "auto" });
  paintMissionRail();
}
function focusMissionCard(index) {
  const card = missionCards[index];
  card.querySelector("input").checked = true;
  scrollMissionCard(card);
  showPointedMission(missionOptions[index].value);
}
function showPointedMission(value) {
  pointedMission = value;
  setText($("missionResult"), "At the pointer: " + (value === "auto" ? "Surprise" : TASK_NAMES[value]));
  $("useMission").disabled = value === missionChoice;
}
function showSavedMission() {
  setText($("missionSaved"), "Saved for your alarm: " + (missionChoice === "auto" ? "Surprise" : TASK_NAMES[missionChoice]));
}
showSavedMission();
showPointedMission(missionChoice);
missionRail.onchange = event => focusMissionCard(missionOptions.findIndex(option => option.value === event.target.value));
$("useMission").onclick = () => {
  missionChoice = pointedMission;
  save("wakeMission", missionChoice);
  showSavedMission();
  focusMissionCard(missionOptions.findIndex(option => option.value === missionChoice));
  $("spinMission").focus({ preventScroll: true });
};
$("spinMission").onclick = () => {
  const spin = $("spinMission"), spinWindow = $("missionSpinWindow");
  if (spin.getAttribute("aria-disabled") === "true") return;
  const value = pickTask(Alarm.env().motion === "denied", Math.random, missionChoice);
  const selected = missionOptions.findIndex(option => option.value === value);
  if (reducedMotion.matches) { focusMissionCard(selected); return; }
  const step = missionCards[1].offsetTop - missionCards[0].offsetTop;
  const count = missionCards.length;
  const current = Math.min(count - 1, Math.max(0, Math.round(missionRail.scrollTop / step)));
  const distance = count * 2 + (selected - current + count) % count;
  const track = document.createElement("div");
  track.className = "mission-spin-track";
  for (let i = -1; i <= distance + 1; i++) {
    track.append(missionCards[(current + i + count) % count].lastElementChild.cloneNode(true));
  }
  spinWindow.replaceChildren(track);
  spinWindow.hidden = false;
  missionRail.inert = true;
  spin.setAttribute("aria-disabled", "true");
  $("useMission").disabled = true;
  setText($("missionResult"), "Spinning…");
  const spinAnimation = track.animate([
    { transform: "translateY(" + -step + "px)" },
    { transform: "translateY(" + -step * (distance + 1) + "px)" },
  ], { duration: 1350, easing: "cubic-bezier(.2,.65,.25,1)", fill: "both" });
  const spinFaces = [...track.children];
  let spinFrame;
  const paintSpin = () => {
    const { progress } = spinAnimation.effect.getComputedTiming();
    paintMissionWheel(spinFaces, 1 + (progress ?? 0) * distance, step);
    spinFrame = requestAnimationFrame(paintSpin);
  };
  paintSpin();
  spinAnimation.onfinish = () => {
    cancelAnimationFrame(spinFrame);
    spinWindow.hidden = true;
    spinWindow.replaceChildren();
    missionRail.inert = false;
    spin.removeAttribute("aria-disabled");
    focusMissionCard(selected);
  };
};
$("missionPractice").onclick = async event => {
  const button = event.target.closest("button[data-mission]");
  if (!button || demo.open || mode === "ring" || mode === "task") return;
  const name = button.dataset.mission;
  const run = ++practiceRun;
  const live = () => run === practiceRun && demo.open && demoStage === "practice";
  setText($("demoLabel"), "Practice mission");
  setText($("closeDemo"), "Exit practice");
  demo.showModal();
  showDemoStage("practice", "", TASK_NAMES[name]);
  const unavailable = () => {
    if (live()) showDemoStage("practiced", "Try another mission or open Sheepalin’ on a phone with motion access.", "Motion unavailable");
  };
  if (name === "shake") {
    motionAsked = true;
    setText($("demoLine"), "Waiting for motion access…");
    const permission = await Tasks.requestMotion().catch(() => "denied");
    if (!live()) return;
    if (permission !== "granted") { unavailable(); return; }
    setText($("demoLine"), "");
  }
  Tasks.run(name, $("demoTask"), {
    roast: "I count sheep for a living and even I’m tired of this.",
    tone,
    onDone: line => { if (live()) showDemoStage("practiced", line.text); },
    onUnavailable: unavailable,
  });
};

let showMinutes = false;
$("countdownDisplay").onclick = () => {
  showMinutes = !showMinutes;
  $("countdownDisplay").setAttribute("aria-pressed", String(showMinutes));
  setText($("countdownHint"), showMinutes ? "Show hours and minutes" : "Show total minutes");
  render();
};
const hhmmOf = d => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
function stopAlarm() {
  // No saved time (storage gone): roll to the same time tomorrow rather than ring again every second.
  try { Alarm.stop(new Date(), curAlarm() || hhmmOf(new Date(ringAt() || Date.now()))); } catch (e) { Alarm.stopSound(); }
}

function runTask(noMotion) {
  const run = ++taskRun, live = () => run === taskRun && mode === "task"; // a snoozed task can't stop the alarm later
  const name = pickTask(noMotion, Math.random, load("lastTask"), missionChoice);
  save("lastTask", name);
  $("taskTitle").dataset.task = name; setText($("taskTitle").lastElementChild, TASK_NAMES[name]);
  if (name !== missionChoice && !reducedMotion.matches) {
    $("taskTitle").animate([{ opacity: .45, transform: "translateY(-7px)" }, { opacity: 1, transform: "none" }], { duration: 250, easing: "ease-out" });
  }
  Tasks.run(name, $("task"), {
    roast: ringText,
    tone,
    onDone: line => {
      if (!live()) return;
      const due = ringAt();
      stopAlarm();
      $("task").textContent = "";
      overlay("stopped", "stopped", fill(line.text), fill(say({ kind: "stopped" }, tone).text));
      $("done").focus();
      recordWake(due);
      if (!$("insightsView").hidden) renderInsights();
    },
    onUnavailable: () => { if (live()) runTask(true); }, // shake got no motion data: never leave the alarm unstoppable
  });
}

function render() {
  const now = new Date(), alarm = curAlarm();
  lightPasture(now);
  if (pokeCount && now.getTime() - lastPokeAt >= POKE_COOLDOWN) {
    pokeCount = 0; pokeLine = null;
  }
  setText($("time"), fmt12(now).replace(/:(\d\d) /, ":$1:" + String(now.getSeconds()).padStart(2, "0") + " "));
  const due = ringAt(), r = Alarm.tick(now);
  if (mode !== "ring" && mode !== "task") {
    if (r === "ring") ring();
    else if (r === "missed") {
      recordAlarmEvent("missed", due);
      // Only news if this page was open when it was due (e.g. snoozed and the phone slept); a ring time that passed while it was closed just rolls on.
      missed = due >= opened; $("ring").hidden = true; $("home").inert = false; mode = "";
      // alarm.js only rolls ringAt from a stored alarmHHMM; with storage blocked, re-arm from memory (then tick is "wait" again).
      if (memAlarm) Alarm.arm(memAlarm);
    }
  }
  const paused = Alarm.paused();
  let tier = 1;
  if (alarm) {
    const at = ringAt(), m = at > now.getTime() ? Math.ceil((at - now.getTime()) / 60000) : countdown(now, alarm).totalMinutes;
    const [h, mm] = alarm.split(":").map(Number);
    const snoozed = Alarm.snoozes() && at > now.getTime();
    const [face, period] = fmt12(snoozed ? new Date(at) : new Date(2000, 0, 1, h, mm)).split(" ");
    setText($("alarmLabel"), snoozed ? "Snoozed until" : "Wake-up time");
    setText($("alarm"), face);
    setText($("alarmPeriod"), period);
    setText($("left"), showMinutes ? m + " min" : shortLeft(m));
    tier = effectiveTier(tierFor(m), Alarm.snoozes());
  } else {
    setText($("alarmLabel"), "Wake-up time");
    setText($("alarm"), "No alarm set");
    setText($("alarmPeriod"), "");
    setText($("left"), "");
  }
  if (((alarm && !paused) || previewTone) && (!mainLine || mainLine.tier !== tier ||
      (mainLine.clock !== "any" && mainLine.clock !== clockWindow(now)))) {
    const line = say({ kind: "tier", tier }, tone);
    mainLine = { ...line, text: fill(line.text) };
  }
  const rushing = now.getTime() < rushUntil;
  const snacking = now.getTime() < hayUntil;
  const stumbling = rushing && now.getTime() < stumbleUntil;
  const shownLine = (snacking ? hayLine : stumbling ? stumbleLine : rushing ? rushLine : pokeLine) || mainLine;
  $("hayReaction").hidden = !snacking;
  pastureStage.toggleAttribute("data-snacking", snacking);
  $("giveHay").setAttribute("aria-disabled", String(snacking));
  setText($("roast"), shownLine?.text || (paused ? "Alarm paused. I'll keep the pasture warm." : "Go on. Tell me what time we're getting up."));
  const citation = shownLine?.source || "";
  const sourceLink = $("lineSourceLink"), sourceUrl = shownLine?.sourceUrl;
  if ($("lineCitation").textContent !== citation || sourceLink.getAttribute("href") !== (sourceUrl || null)) $("lineSource").open = false;
  setText($("lineCitation"), citation);
  $("lineSource").hidden = !citation;
  sourceLink.hidden = !sourceUrl;
  if (sourceUrl && sourceLink.getAttribute("href") !== sourceUrl) sourceLink.setAttribute("href", sourceUrl);
  else if (!sourceUrl) sourceLink.removeAttribute("href");
  const remaining = sleepFraction(now.getTime(), Number(load("armedAt")), ringAt());
  $("alarmTrail").style.setProperty("--trail-progress", ((1 - remaining) * 100).toFixed(2) + "%");
  $("countdownDisplay").hidden = !alarm || paused;
  const env = Alarm.env();
  const scheduled = ringAt() > now.getTime();
  const ready = scheduled && env.audioUnlocked && env.wakeLock;
  $("armed").dataset.on = ready;
  $("armed").hidden = !alarm;
  let readiness = "Ready here";
  if (paused) readiness = "Paused";
  else if (!scheduled) readiness = "Not scheduled";
  else if (!env.audioUnlocked) readiness = "Sound off";
  else if (!env.wakeLock) readiness = "Keep screen awake";
  else if (memAlarm) readiness = "Armed for this session";
  setText($("armed").lastElementChild, readiness);
  $("alarmNotice").hidden = !alarm || paused;
  $("nextAlarmDate").hidden = !scheduled;
  if (scheduled) setText($("nextAlarmDate"), "Next ring: " + new Date(ringAt()).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }));
  $("pauseAlarm").hidden = !alarm;
  $("skipAlarm").hidden = !scheduled || !alarm;
  $("skipAlarm").disabled = !!alarm && scheduled && !Alarm.snoozes() && ringAt() > nextRingAt(now, alarm);
  setText($("pauseAlarm"), paused ? "Resume alarm" : "Pause alarm");
  if (memAlarm) env.alarmSet = true;
  if (storageBroken) env.storage = false;
  env.missed = missed;
  const w = paused ? [] : warningsFor(env);
  $("enableAlarmSound").hidden = w[0] !== "audio";
  $("warn").hidden = !w.length || w[0] === "noalarm";
  if (!$("warn").hidden) {
    const l = warnLines[w[0]] || (warnLines[w[0]] = say({ kind: "warn", warn: w[0] }));
    setText($("warnLine"), w[0] === "audio" ? "Your alarm is set. Enable sound so it can ring." : fill(l.text));
    setText($("warnDo"), DO[w[0]] || ""); $("warnDo").hidden = !DO[w[0]];
  }
  const still = reducedMotion.matches || (mode !== "ring" && mode !== "task" && now - lastTouch > 60000);
  const restingState = pokeLine?.state || mainLine?.state || "tier1";
  const lyingDown = restingState === "tier3" || restingState === "tier4";
  setText($("sheepActivity"), snacking ? "Snacking" : stumbling ? "Recovering" : rushing && !reducedMotion.matches ? "Sprinting" : lyingDown ? "Resting" : "Counting sheep");
  updatePasture(lyingDown ? "tier4" : restingState, still);
  if (mode) setSheep($("ringSheep"), ringState, still);
  renderStreak(now);
}

let panelTrigger = $("change"), previewing = false;
function openAlarmSettings(trigger, soundOnly) {
  panelTrigger = trigger;
  setText($("settingsFeedback"), "");
  setText($("panelTitle"), soundOnly ? "Alarm sound" : "Change alarm");
  $("picker").value = curAlarm() || "06:00";
  setText($("adjustedTime"), "");
  const currentSound = Alarm.sound();
  for (const option of soundOptions) option.checked = option.value === currentSound;
  setText($("draftSound"), soundName(currentSound));
  setSoundOptionsOpen(soundOnly);
  $("timeField").hidden = $("panelNote").hidden = $("save").hidden = soundOnly;
  $("saveSound").hidden = !soundOnly;
  $("timeError").hidden = $("saveErr").hidden = $("previewError").hidden = true;
  $("picker").removeAttribute("aria-invalid");
  panel.showModal();
  $("panelTitle").focus();
}
$("change").onclick = () => openAlarmSettings($("change"), false);
$("quickAlarm").onclick = () => openAlarmSettings($("quickAlarm"), false);
$("soundSettings").onclick = () => openAlarmSettings($("soundSettings"), true);
function setSoundOptionsOpen(open) {
  $("alarmSound").hidden = !open;
  $("toggleSoundOptions").setAttribute("aria-expanded", String(open));
}
$("toggleSoundOptions").onclick = () => setSoundOptionsOpen($("alarmSound").hidden);

function endSoundPreview() {
  previewing = false;
  setText($("previewSound"), "Preview sound");
}
function stopSoundPreview() {
  Alarm.stopPreview();
  endSoundPreview();
}
$("previewSound").onclick = () => {
  if (previewing) { stopSoundPreview(); return; }
  previewing = Alarm.beep(selectedSound(), .35, endSoundPreview);
  $("previewError").hidden = previewing;
  if (previewing) setText($("previewSound"), "Stop preview");
};
$("alarmSound").onchange = () => {
  stopSoundPreview();
  setText($("draftSound"), soundName(selectedSound()));
  $("previewError").hidden = true;
};
function closeAlarmSettings() {
  if (!panel.open) return;
  stopSoundPreview();
  panel.close();
  panelTrigger.focus();
}
$("cancel").onclick = closeAlarmSettings;
panel.oncancel = e => { e.preventDefault(); closeAlarmSettings(); };
panel.onclick = e => {
  if (e.target !== panel) return;
  const rect = panel.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) closeAlarmSettings();
};
$("saveSound").onclick = () => {
  const saved = Alarm.setSound(selectedSound());
  setText($("currentSound"), soundName(Alarm.sound()));
  closeAlarmSettings();
  setText($("settingsFeedback"), saved ? "Alarm sound saved." : "Sound updated for this session only.");
};
$("picker").oninput = () => {
  $("timeError").hidden = true;
  $("picker").removeAttribute("aria-invalid");
};
$("timeAdjust").onclick = event => {
  const button = event.target.closest("[data-minutes]");
  if (!button) return;
  const picker = $("picker");
  picker.value = shiftAlarmTime(picker.value || curAlarm() || "06:00", Number(button.dataset.minutes));
  picker.oninput();
  const [hour, minute] = picker.value.split(":").map(Number);
  setText($("adjustedTime"), fmt12(new Date(2000, 0, 1, hour, minute)));
};
$("save").onclick = () => {
  const v = $("picker").value;
  if (!v) {
    $("timeError").hidden = false;
    $("picker").setAttribute("aria-invalid", "true");
    $("picker").focus();
    return;
  }
  if (!motionAsked) { motionAsked = true; Tasks.requestMotion(); } // first, inside the tap: iOS only asks from a gesture
  let ok = true;
  try { localStorage.setItem(KEY, v); memAlarm = null; } catch (err) { ok = false; storageBroken = true; memAlarm = v; }
  Alarm.setSound(selectedSound());
  setText($("currentSound"), soundName(Alarm.sound()));
  startCount();
  Alarm.arm(v); // persists synchronously (or in memory); the returned promise can hang, so don't wait for it
  missed = false; mainLine = null; pokeCount = 0; pokeLine = null;
  // Storage blocked: armed for this page only, and the panel stays open so the user reads why.
  $("saveErr").hidden = ok;
  if (ok) closeAlarmSettings();
  else stopSoundPreview();
  Alarm.beep(); // inside the tap, so the person hears the alarm sound works at this volume
  render();
  if (!ok) $("saveErr").scrollIntoView({ block: "nearest" });
};
$("snooze").onclick = () => {
  taskRun++; Tasks.cancel(); $("task").textContent = ""; // snooze is allowed mid-task; drop the task
  recordAlarmEvent("snooze", Date.now());
  const n = Alarm.snooze(new Date());
  const line = say({ kind: "snooze", snooze: Math.min(3, n) }, tone === "reality" ? "mix" : tone);
  overlay("snooze", "snooze", fill(line.text), "Rings again at " + fmt12(new Date(ringAt() || Date.now() + 5 * 60000)));
};
$("testAlarm").onclick = () => {
  if (Alarm.beep(Alarm.sound(), .65, () => setText($("alarmFeedback"), "Sound test finished. Check media volume and audio output if you didn't hear it."))) {
    setText($("alarmFeedback"), "Playing your alarm sound.");
  } else setText($("alarmFeedback"), "Couldn't start the sound test.");
};
$("pauseAlarm").onclick = () => {
  const alarmTime = curAlarm();
  if (!alarmTime) return;
  if (Alarm.paused()) {
    Alarm.arm(alarmTime);
    startCount(true);
    setText($("alarmFeedback"), "Alarm resumed.");
  } else {
    Alarm.pause();
    setText($("alarmFeedback"), "Alarm paused until you resume it.");
  }
  mainLine = null;
  render();
};
$("skipAlarm").onclick = () => {
  if (!Alarm.skip(curAlarm())) return;
  startCount(true);
  setText($("alarmFeedback"), "Next alarm skipped. Your daily schedule will continue after it.");
  render();
};
$("stop").onclick = () => { overlay("task", "task", "", ""); runTask(Alarm.env().motion === "denied"); };
$("done").onclick = () => {
  $("ring").hidden = true; $("home").inert = false; mode = ""; mainLine = null;
  startCount(true); render();
  const active = $("appNav").querySelector('[aria-current="page"]');
  if ($("change").getClientRects().length) $("change").focus();
  else active.focus();
};

// Any tap restores sound and the wake lock (lost on an overnight reload) and wakes the sheep up.
const unlock = () => { const e = Alarm.env(); if (!e.audioUnlocked || !e.wakeLock) Alarm.unlock(); };
$("enableAlarmSound").onclick = async () => {
  await Alarm.unlock();
  const hadFocus = document.activeElement === $("enableAlarmSound");
  render();
  if (hadFocus && $("enableAlarmSound").hidden && !mode) $("change").focus({ preventScroll: true });
};
document.addEventListener("pointerdown", event => {
  lastTouch = Date.now();
  // Clearing a warning can move the pressed control before its click is delivered.
  if (event.target.closest("a, button, label, input, textarea, summary")) return;
  if (curAlarm() && !Alarm.paused()) { missed = false; unlock(); }
  render();
});
// click too: on touch screens only pointerup/click count as a user gesture, which iOS needs for audio and motion.
document.addEventListener("click", event => {
  if (!curAlarm() || Alarm.paused() || event.target.closest("#enableAlarmSound")) return;
  missed = false;
  unlock();
  if (!motionAsked && Alarm.env().motion === "unknown") { motionAsked = true; Tasks.requestMotion(); }
});

// Alarm time saved before the alarm engine existed: arm it so it actually rings.
if (load(KEY) && !ringAt() && !Alarm.paused()) { startCount(); Alarm.arm(load(KEY)); }
showScreen();
render();
if (location.hash === "#demo") openDemo();
window.addEventListener("hashchange", () => {
  showScreen(true);
  if (location.hash === "#demo") openDemo();
});
window.addEventListener("storage", event => {
  if (event.key === "alarmEvents") {
    alarmEvents = readAlarmEvents();
    if (!$("insightsView").hidden) renderInsights();
  }
  if (event.key !== "wakeHistory") return;
  wakeHistory = readWakeHistory();
  renderStreak(new Date(), true);
  if (!$("insightsView").hidden) renderInsights();
});
setInterval(render, 1000);
