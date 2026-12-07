import { CRAMP_LEVELS, DEFAULT_SETTINGS, FLOW_LEVELS, LIBIDO_LEVELS, OVULATION_TEST_RESULTS, PAINKILLERS, SYMPTOMS } from './cycle.js';
import { isIsoDate } from './dates.js';
import { idbDelete, idbGet, idbPut, openDatabase } from './idb.js';

// The data lives in IndexedDB. Before sync it lived in localStorage under STORAGE_KEY; on first load it is moved
// across, and the old copy is kept under MIGRATED_KEY for one release as a safety net.
const STORAGE_KEY = 'mtracker.v1';
const MIGRATED_KEY = 'mtracker.v1.migrated';
const CORRUPT_BACKUP_KEY = 'mtracker.v1.corrupt';
const DATABASE = 'tide';
const STORES = ['data', 'keys'];
const TOMBSTONE_KEY = /^log:(.+)$/;

// updatedAt and tombstones are for sync: when each day and the settings last changed, and which days were cleared.
export const EMPTY_DATA = { logs: {}, settings: { ...DEFAULT_SETTINGS, updatedAt: 0 }, tombstones: {} };

let databasePromise = null;

export function openTideDatabase() {
  databasePromise ??= openDatabase(DATABASE, STORES).catch((error) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

// For tests: forget the open database, so the next call opens a fresh one.
export function closeTideDatabase() {
  databasePromise?.then((db) => db.close(), () => {});
  databasePromise = null;
}

export async function loadData(storage = globalThis.localStorage) {
  let db;
  try {
    db = await openTideDatabase();
  } catch {
    // No IndexedDB (rare): carry on with localStorage, as before.
    return loadFromLocalStorage(storage);
  }
  let saved;
  try {
    saved = await idbGet(db, 'data', 'current');
  } catch {
    // IndexedDB opened but cannot be read (for example a full disk): same as having none.
    return loadFromLocalStorage(storage);
  }
  if (saved !== undefined) {
    try {
      return parseData(saved).data;
    } catch {
      // Keep the unreadable data aside instead of overwriting it on the next save.
      await idbPut(db, 'data', 'corrupt', saved).catch(() => {});
      return EMPTY_DATA;
    }
  }
  return moveFromLocalStorage(db, storage);
}

async function moveFromLocalStorage(db, storage) {
  const raw = readItem(storage, STORAGE_KEY);
  if (raw === null) return EMPTY_DATA;
  const data = loadFromLocalStorage(storage);
  if (data === EMPTY_DATA) return EMPTY_DATA;
  try {
    await idbPut(db, 'data', 'current', data);
    const copied = await idbGet(db, 'data', 'current');
    if (JSON.stringify(copied) !== JSON.stringify(data)) return data;
    storage.setItem(MIGRATED_KEY, raw);
    storage.removeItem(STORAGE_KEY);
  } catch {
    // The copy failed: localStorage keeps the data, and the next load tries again.
  }
  return data;
}

function loadFromLocalStorage(storage) {
  const raw = readItem(storage, STORAGE_KEY);
  if (raw === null) return EMPTY_DATA;
  try {
    return parseData(JSON.parse(raw)).data;
  } catch {
    try {
      storage.setItem(CORRUPT_BACKUP_KEY, raw);
    } catch {
      /* nothing more we can do */
    }
    return EMPTY_DATA;
  }
}

function readItem(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// Asks the browser not to clear this site's storage on its own (for example when disk space runs low).
// The browser decides; a refusal or an unsupported browser just leaves storage as it was.
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// Resolves true once the data is safely stored.
export async function saveData(data, storage = globalThis.localStorage) {
  try {
    await idbPut(await openTideDatabase(), 'data', 'current', data);
    return true;
  } catch {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }
}

// The sync key for this device: { key, salt }, where key is a CryptoKey that cannot be read out, only used.
export async function loadSyncKey() {
  return idbGet(await openTideDatabase(), 'keys', 'sync');
}

export async function saveSyncKey(syncKey) {
  await idbPut(await openTideDatabase(), 'keys', 'sync', syncKey);
}

export async function forgetSyncKey() {
  await idbDelete(await openTideDatabase(), 'keys', 'sync');
}

// Validates every entry and reports all problems at once; invalid entries are skipped.
export function parseData(json) {
  const errors = [];
  if (typeof json !== 'object' || json === null || typeof json.logs !== 'object' || json.logs === null) {
    throw new Error('Expected an object with a "logs" field.');
  }
  const logs = {};
  for (const [date, dayLog] of Object.entries(json.logs)) {
    const dayErrors = collectDayLogErrors(date, dayLog);
    if (dayErrors.length > 0) errors.push(...dayErrors);
    else logs[date] = normalizeDayLog(dayLog);
  }
  const settings = { ...DEFAULT_SETTINGS, updatedAt: parseUpdatedAt(json.settings?.updatedAt) };
  for (const [name, defaultValue] of Object.entries(DEFAULT_SETTINGS)) {
    const value = json.settings?.[name];
    if (value === undefined) continue;
    if (Number.isInteger(value) && value > 0 && value <= 90) settings[name] = value;
    else errors.push(`settings.${name}: "${value}" is not a whole number between 1 and 90; kept ${defaultValue}.`);
  }
  const tombstones = parseTombstones(json.tombstones, errors);
  return { data: { logs, settings, tombstones }, errors };
}

// Data saved before sync has no times; it counts as older than any edit made with sync.
function parseUpdatedAt(updatedAt) {
  return Number.isSafeInteger(updatedAt) && updatedAt >= 0 ? updatedAt : 0;
}

function parseTombstones(tombstones, errors) {
  if (tombstones === undefined) return {};
  if (typeof tombstones !== 'object' || tombstones === null || Array.isArray(tombstones)) {
    errors.push(`tombstones: expected an object, got "${JSON.stringify(tombstones)}".`);
    return {};
  }
  const parsed = {};
  for (const [key, deletedAt] of Object.entries(tombstones)) {
    const date = TOMBSTONE_KEY.exec(key)?.[1];
    if (!date || !isIsoDate(date)) errors.push(`tombstones: "${key}" is not "log:" followed by a date.`);
    else if (!Number.isSafeInteger(deletedAt) || deletedAt < 0) errors.push(`tombstones: "${key}" has no valid time.`);
    else parsed[key] = deletedAt;
  }
  return parsed;
}

function collectDayLogErrors(date, dayLog) {
  const errors = [];
  if (!isIsoDate(date)) errors.push(`${date}: "${date}" is not a date in YYYY-MM-DD format.`);
  if (typeof dayLog !== 'object' || dayLog === null) {
    errors.push(`${date}: expected an object, got "${JSON.stringify(dayLog)}".`);
    return errors;
  }
  if (dayLog.flow !== undefined && !FLOW_LEVELS.includes(dayLog.flow))
    errors.push(`${date}: flow "${dayLog.flow}" is not one of ${FLOW_LEVELS.join(', ')}.`);
  if (dayLog.cramps !== undefined && !(Number.isInteger(dayLog.cramps) && dayLog.cramps >= 0 && dayLog.cramps < CRAMP_LEVELS.length))
    errors.push(`${date}: cramps "${dayLog.cramps}" is not a number from 0 to ${CRAMP_LEVELS.length - 1}.`);
  if (dayLog.symptoms !== undefined) {
    if (!Array.isArray(dayLog.symptoms)) errors.push(`${date}: symptoms "${dayLog.symptoms}" is not a list.`);
    else
      for (const symptom of dayLog.symptoms)
        if (!SYMPTOMS.includes(symptom)) errors.push(`${date}: symptom "${symptom}" is not one of ${SYMPTOMS.join(', ')}.`);
  }
  if (dayLog.painkillers !== undefined) {
    if (!Array.isArray(dayLog.painkillers)) errors.push(`${date}: painkillers "${dayLog.painkillers}" is not a list.`);
    else
      for (const painkiller of dayLog.painkillers)
        if (!PAINKILLERS.includes(painkiller))
          errors.push(`${date}: painkiller "${painkiller}" is not one of ${PAINKILLERS.join(', ')}.`);
  }
  if (dayLog.libido !== undefined && dayLog.libido !== null && !LIBIDO_LEVELS.includes(dayLog.libido))
    errors.push(`${date}: libido "${dayLog.libido}" is not one of ${LIBIDO_LEVELS.join(', ')}.`);
  if (dayLog.ovulationTest !== undefined && dayLog.ovulationTest !== null && !OVULATION_TEST_RESULTS.includes(dayLog.ovulationTest))
    errors.push(`${date}: ovulationTest "${dayLog.ovulationTest}" is not one of ${OVULATION_TEST_RESULTS.join(', ')}.`);
  if (dayLog.unprotectedSex !== undefined && typeof dayLog.unprotectedSex !== 'boolean')
    errors.push(`${date}: unprotectedSex "${dayLog.unprotectedSex}" is not true or false.`);
  if (dayLog.notes !== undefined && typeof dayLog.notes !== 'string')
    errors.push(`${date}: notes "${dayLog.notes}" is not text.`);
  return errors;
}

function normalizeDayLog(dayLog) {
  return {
    flow: dayLog.flow ?? 'none',
    cramps: dayLog.cramps ?? 0,
    symptoms: dayLog.symptoms ?? [],
    painkillers: dayLog.painkillers ?? [],
    libido: dayLog.libido ?? null,
    ovulationTest: dayLog.ovulationTest ?? null,
    notes: dayLog.notes ?? '',
    unprotectedSex: dayLog.unprotectedSex ?? false,
    updatedAt: parseUpdatedAt(dayLog.updatedAt),
  };
}
