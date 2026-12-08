// Stamps what changed between two versions of the app's data, so sync can tell which device's copy is newer.
// Every user edit goes through here; data that arrives from sync does not, so it keeps the times it came with.
//
// Changed or added days get updatedAt: now and lose any tombstone. Removed days get a tombstone.
// Settings get updatedAt: now when one of their values changed.
export function recordChanges(previous, next, now) {
  if (next === previous) return previous;
  const tombstones = combineTombstones(previous.tombstones, next.tombstones);
  const logs = {};
  for (const [date, dayLog] of Object.entries(next.logs)) {
    if (dayLog === previous.logs[date]) {
      logs[date] = dayLog;
    } else {
      logs[date] = { ...dayLog, updatedAt: now };
      delete tombstones[logTombstone(date)];
    }
  }
  for (const date of Object.keys(previous.logs)) {
    if (!(date in next.logs)) tombstones[logTombstone(date)] = now;
  }
  const settings = haveSameValues(previous.settings, next.settings) ? next.settings : { ...next.settings, updatedAt: now };
  return { ...next, logs, settings, tombstones };
}

// Every unit stamped now: used when sync is first turned on, so this device's data wins on the server.
export function stampEverything(data, now) {
  const logs = Object.fromEntries(Object.entries(data.logs).map(([date, dayLog]) => [date, { ...dayLog, updatedAt: now }]));
  return { ...data, logs, settings: { ...data.settings, updatedAt: now } };
}

export function logTombstone(date) {
  return `log:${date}`;
}

// Keeps the later deletion time for each key.
export function combineTombstones(first = {}, second = {}) {
  const combined = { ...first };
  for (const [key, deletedAt] of Object.entries(second)) combined[key] = Math.max(combined[key] ?? 0, deletedAt);
  return combined;
}

function haveSameValues(first, second) {
  if (first === second) return true;
  const names = new Set([...Object.keys(first), ...Object.keys(second)]);
  names.delete('updatedAt');
  return [...names].every((name) => first[name] === second[name]);
}
