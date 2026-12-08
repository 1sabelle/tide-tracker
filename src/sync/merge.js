import { combineTombstones, logTombstone } from './changes.js';

// Combines this device's data with another copy. For each day, and for the settings as one unit, the copy with
// the later updatedAt wins. A tombstone removes a day when it is at least as recent as the day's newest edit.
//
// The result does not depend on which side is local, so two devices merging the same copies end up identical.
export function mergeData(local, remote) {
  const tombstones = combineTombstones(local.tombstones, remote.tombstones);
  const logs = {};
  const dates = [...new Set([...Object.keys(local.logs), ...Object.keys(remote.logs)])].sort();
  for (const date of dates) {
    const dayLog = newer(local.logs[date], remote.logs[date]);
    const deletedAt = tombstones[logTombstone(date)];
    if (deletedAt === undefined || dayLog.updatedAt > deletedAt) logs[date] = dayLog;
  }
  return { logs, settings: newer(local.settings, remote.settings), tombstones };
}

// Whether two copies hold the same data, whatever order their keys are in.
export function sameData(first, second) {
  return stableStringify(first) === stableStringify(second);
}

function newer(first, second) {
  if (first === undefined) return second;
  if (second === undefined) return first;
  if (first.updatedAt !== second.updatedAt) return first.updatedAt > second.updatedAt ? first : second;
  // Same time on both devices: pick by content, so both devices make the same choice.
  return stableStringify(first) >= stableStringify(second) ? first : second;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}
