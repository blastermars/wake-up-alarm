// Pure alarm rules. Browser: classic script. Node: require.

function tierFor(m) { return m > 420 ? 1 : m > 300 ? 2 : m > 180 ? 3 : 4; }
function effectiveTier(tier, snoozes) { return Math.min(4, tier + snoozes); }
function clockWindow(now) { const h = now.getHours(); return h >= 20 || h < 6 ? "night" : "day"; }

function pastureLight(now) {
  const minutes = now.getHours() * 60 + now.getMinutes();
  const night = minutes < 360 || minutes >= 1080;
  const progress = ((minutes - (night ? 1080 : 360) + 1440) % 1440) / 720;
  return { night, position: progress * 2 - 1, elevation: Math.sin(Math.PI * progress) };
}

// Pick candidates[floor(rand*n)]; if it is lastId and n > 1, take the next one.
function _pick(list, rand, last, id) {
  const i = Math.floor(rand() * list.length);
  const j = list.length > 1 && id(list[i]) === last ? (i + 1) % list.length : i;
  return list[j];
}

function pickLine(lines, where, now, rand, lastId) {
  const base = lines.filter(l => Object.keys(where).every(k => l[k] === where[k]));
  let c = base.filter(l => l.clock === "any" || l.clock === clockWindow(now));
  if (!c.length) c = base; // a mistimed line beats a crash
  return _pick(c, rand, lastId, l => l.id);
}

// Dark humor is opt-in. A specific tone falls back to the regular mix when an event lacks that tone.
function pickSheepLine(lines, where, tone, now, rand, lastId) {
  const matches = lines.filter(l => (l.clock === "any" || l.clock === clockWindow(now)) &&
    Object.keys(where).every(k => l[k] === where[k]));
  const preferred = matches.filter(l => l.tone === tone);
  const choices = preferred.length ? preferred : matches.filter(l => l.tone === "blunt" || l.tone === "funny");
  return _pick(choices, rand, lastId, l => l.id);
}

function pickTask(motionDenied, rand, last, preferred) {
  const all = ["reaction", "shake", "retype", "reason"];
  const available = motionDenied ? all.filter(t => t !== "shake") : all;
  return available.includes(preferred) ? preferred : _pick(available, rand, last, t => t);
}

function shiftAlarmTime(hhmm, delta) {
  const [hours, minutes] = hhmm.split(":").map(Number);
  const adjusted = ((hours * 60 + minutes + delta) % 1440 + 1440) % 1440;
  const pad = value => String(value).padStart(2, "0");
  return pad(Math.floor(adjusted / 60)) + ":" + pad(adjusted % 60);
}

// Wall-clock math, so a DST change doesn't shift the ring. Alarm == this minute means tomorrow.
function nextRingAt(now, alarmHHMM) {
  const [h, m] = alarmHHMM.split(":").map(Number), t = new Date(now.getTime());
  t.setHours(h, m, 0, 0);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t.getTime();
}

function checkRing(nowMs, ringAtMs) {
  const d = nowMs - ringAtMs;
  return d < 0 ? "wait" : d <= 60 * 60000 ? "ring" : "missed";
}

function nextRingAfterStop(now, alarmHHMM) { return nextRingAt(new Date(now.getTime() + 60000), alarmHHMM); }

function nextRingAfterSkip(due, alarmHHMM) {
  const nextDay = new Date(due);
  const [hour, minute] = alarmHHMM.split(":").map(Number);
  nextDay.setDate(nextDay.getDate() + 1);
  nextDay.setHours(hour, minute, 0, 0);
  return nextDay.getTime();
}

// Banner shows only the first: what stops tonight's ring (audio, wake lock) beats missed and storage.
function warningsFor(env) {
  const w = [];
  if (!env.alarmSet) { if (!env.storage) w.push("storage"); w.push("noalarm"); } // storage explains noalarm
  if (!env.audioUnlocked) w.push("audio");
  if (!env.wakeLock) w.push("wakelock");
  if (env.missed) w.push("missed");
  if (!env.storage && env.alarmSet) w.push("storage");
  if (env.motion === "denied") w.push("motion");
  return w;
}

function normalizeForRetype(s) { return s.toLowerCase().replace(/[^a-z0-9]/g, ""); }
// Stray characters after the full text don't block it.
function retypeDone(typed, target) { return normalizeForRetype(typed).startsWith(normalizeForRetype(target)); }

// Share of the night still left, 0..1, for the dial. No usable armedAt: measure against an 8 h night.
function sleepFraction(nowMs, armedAtMs, ringAtMs) {
  const span = armedAtMs && armedAtMs < ringAtMs ? ringAtMs - armedAtMs : 8 * 3600000;
  return Math.min(1, Math.max(0, (ringAtMs - nowMs) / span));
}

function reactionBucket(ms) { return ms < 350 ? "fast" : ms < 550 ? "ok" : ms < 900 ? "slow" : "zombie"; }

function wakeStreak(completions, now) {
  // Use local calendar dates, then number those dates in UTC so DST cannot shorten or lengthen a day.
  const dayNumber = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  const today = dayNumber(now);
  const completedDays = new Set(completions.filter(at => at <= now.getTime()).map(at => dayNumber(new Date(at))));
  let day = completedDays.has(today) ? today : today - 1;
  let length = 0;
  while (completedDays.has(day)) { length++; day--; }
  const week = Array.from({ length: 7 }, (_, index) => {
    const offset = index - 6;
    return { date: new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset), done: completedDays.has(today + offset) };
  });
  return { length, week };
}

if (typeof module !== "undefined") module.exports = { tierFor, effectiveTier, clockWindow, pastureLight, pickLine, pickSheepLine, pickTask, shiftAlarmTime, nextRingAt, checkRing, nextRingAfterStop, nextRingAfterSkip, warningsFor, reactionBucket, sleepFraction, normalizeForRetype, retypeDone, wakeStreak };
