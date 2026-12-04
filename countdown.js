// Pure: minutes from `now` (a Date, seconds ignored) until the next alarmHHMM ("HH:MM", 24h).
// Alarm equal to the current minute means 24 hours.
function countdown(now, alarmHHMM) {
  const [h, m] = alarmHHMM.split(":").map(Number);
  let diff = (h * 60 + m) - (now.getHours() * 60 + now.getMinutes());
  if (diff <= 0) diff += 24 * 60;
  return { hours: Math.floor(diff / 60), minutes: diff % 60, totalMinutes: diff };
}

function formatLeft({ hours, minutes }) {
  const p = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  const parts = [];
  if (hours) parts.push(p(hours, "hour"));
  if (minutes) parts.push(p(minutes, "minute"));
  return parts.join(" ") + " left";
}

if (typeof module !== "undefined") module.exports = { countdown, formatLeft };
