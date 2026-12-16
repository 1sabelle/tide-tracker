// Counts an activity logged in Scry (by default "ligg") as unprotected sex in Tide. Tide only reads Scry's synced
// document, never writes it: it is decrypted with Scry's sync passphrase, entered once on this device, and only the
// activity names (for choosing one) and the times of the chosen activity are kept. See sync/docs/app-links-spec.md.
import { EMPTY_DAY_LOG } from './cycle.js';
import { isIsoDate } from './dates.js';
import { idbDelete, idbGet, idbPut } from './idb.js';
import { openTideDatabase } from './storage.js';
import { decryptDocument, deriveKey, fromBase64 } from './sync/crypto.js';

export const SCRY_APP = 'scry';
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_ACTIVITY_NAME = /^ligg\b/i;
const STORE_KEY = 'scry';

export class NothingInScryError extends Error {
  constructor() {
    super('Scry has nothing synced yet. Turn on sync in Scry first.');
    this.name = 'NothingInScryError';
  }
}

// The part of Scry's document Tide keeps: every activity's id and name, and for the chosen activity, the times it
// was logged on each date ({ "2026-12-16": ["08:10", "22:45"] }). The dates are Scry's: with a day start later than
// midnight in Scry, an entry just after midnight belongs to the day before, as it does there.
export function reduceScryDocument(document, activityId) {
  if (typeof document !== 'object' || document === null || !Array.isArray(document.activities) || typeof document.days !== 'object' || document.days === null) {
    throw new Error('This is not a Scry document.');
  }
  const activities = document.activities
    .filter((activity) => typeof activity?.id === 'string' && typeof activity.name === 'string')
    .map((activity) => ({ id: activity.id, name: activity.name, archived: activity.archived === true }));
  const times = {};
  for (const [date, day] of Object.entries(document.days)) {
    if (!isIsoDate(date) || !Array.isArray(day?.activitiesDone)) continue;
    const logged = day.activitiesDone
      .filter((done) => done?.activityId === activityId && TIME_PATTERN.test(done.time))
      .map((done) => done.time)
      .sort();
    if (logged.length > 0) times[date] = logged;
  }
  return { activities, times };
}

// The activity counted when none was chosen: the first one named "ligg …" still in use, then any named so.
export function defaultActivityId(activities) {
  const named = activities.filter((activity) => DEFAULT_ACTIVITY_NAME.test(activity.name.trim()));
  return (named.find((activity) => !activity.archived) ?? named[0])?.id ?? null;
}

// Links this device to Scry with Scry's passphrase. remote is Scry's stored document from the sync API.
// A wrong passphrase throws WrongPassphraseError.
export async function linkScry(passphrase, remote) {
  if (!remote) throw new NothingInScryError();
  const salt = fromBase64(remote.envelope.salt);
  const key = await deriveKey(passphrase, salt);
  const document = await decryptDocument(key, remote.envelope, SCRY_APP);
  const activityId = defaultActivityId(reduceScryDocument(document, null).activities);
  const link = { key, salt, activityId };
  return { link, copy: readCopy(document, activityId) };
}

// A fresh copy of Scry's data with the key and activity this device already has.
export async function refreshScry(link, remote) {
  if (!remote) throw new NothingInScryError();
  return readCopy(await decryptDocument(link.key, remote.envelope, SCRY_APP), link.activityId);
}

function readCopy(document, activityId) {
  return { ...reduceScryDocument(document, activityId), fetchedAt: Date.now() };
}

// The day logs as shown: a day with the chosen Scry activity counts as unprotected sex, and carries the times it was
// logged in Scry as scrySexTimes. The stored logs are not changed.
export function withScrySex(logs, times) {
  if (!times || Object.keys(times).length === 0) return logs;
  const shown = { ...logs };
  for (const [date, dayTimes] of Object.entries(times)) {
    shown[date] = { ...EMPTY_DAY_LOG, ...logs[date], unprotectedSex: true, scrySexTimes: dayTimes };
  }
  return shown;
}

export async function loadScryLink() {
  const db = await openTideDatabase();
  const link = await idbGet(db, 'keys', STORE_KEY);
  if (!link) return null;
  return { link, copy: (await idbGet(db, 'data', STORE_KEY)) ?? null };
}

export async function saveScryLink(link, copy) {
  const db = await openTideDatabase();
  await idbPut(db, 'keys', STORE_KEY, link);
  await idbPut(db, 'data', STORE_KEY, copy);
}

export async function saveScryCopy(copy) {
  await idbPut(await openTideDatabase(), 'data', STORE_KEY, copy);
}

export async function forgetScryLink() {
  const db = await openTideDatabase();
  await idbDelete(db, 'keys', STORE_KEY);
  await idbDelete(db, 'data', STORE_KEY);
}
