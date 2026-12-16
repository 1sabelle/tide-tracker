import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeTideDatabase } from './storage.js';
import { WrongPassphraseError, deriveKey, encryptDocument, newSalt } from './sync/crypto.js';
import {
  NothingInScryError,
  defaultActivityId,
  forgetScryLink,
  linkScry,
  loadScryLink,
  reduceScryDocument,
  refreshScry,
  saveScryLink,
  withScrySex,
} from './scryLink.js';

const done = (id, activityId, time, note = '') => ({ id, activityId, time, note, updatedAt: 1 });
const scry = {
  habits: [],
  emotions: [],
  tags: [],
  activities: [
    { id: 'a-coffee', name: 'kaffe ☕', archived: false },
    { id: 'a-old', name: 'ligg (gammal)', archived: true },
    { id: 'a-sex', name: 'ligg 🤍', archived: false },
  ],
  dayStartTime: '00:00',
  days: {
    '2026-12-14': { checkIns: [{ id: 'c', time: '09:00', mood: 4, emotions: [], tags: [], note: 'private' }], habitsDone: [], activitiesDone: [done('1', 'a-sex', '22:45', 'private'), done('2', 'a-coffee', '08:00'), done('3', 'a-sex', '08:10')], gratitude: 'private', success: '' },
    '2026-12-15': { checkIns: [], habitsDone: [], activitiesDone: [done('4', 'a-coffee', '08:00')], gratitude: '', success: '' },
    '2026-12-16': { checkIns: [], habitsDone: [], activitiesDone: [done('5', 'a-sex', 'later')], gratitude: '', success: '' },
  },
  tombstones: {},
};

beforeEach(() => {
  closeTideDatabase();
  globalThis.indexedDB = new IDBFactory();
});

describe('reduceScryDocument', () => {
  it("keeps activity names and the chosen activity's times, sorted, and nothing else", () => {
    expect(reduceScryDocument(scry, 'a-sex')).toEqual({
      activities: [
        { id: 'a-coffee', name: 'kaffe ☕', archived: false },
        { id: 'a-old', name: 'ligg (gammal)', archived: true },
        { id: 'a-sex', name: 'ligg 🤍', archived: false },
      ],
      times: { '2026-12-14': ['08:10', '22:45'] },
    });
  });

  it('keeps no times when no activity is chosen', () => {
    expect(reduceScryDocument(scry, null).times).toEqual({});
  });

  it('refuses something that is not a Scry document', () => {
    expect(() => reduceScryDocument({ logs: {} }, 'a-sex')).toThrow();
  });
});

describe('defaultActivityId', () => {
  it('picks the "ligg" activity still in use', () => {
    expect(defaultActivityId(scry.activities)).toBe('a-sex');
  });

  it('falls back to an archived one, or none', () => {
    expect(defaultActivityId([{ id: 'x', name: 'Ligg', archived: true }])).toBe('x');
    expect(defaultActivityId([{ id: 'y', name: 'liggande', archived: false }, { id: 'z', name: 'kaffe', archived: false }])).toBeNull();
  });
});

describe('withScrySex', () => {
  it('counts a day with the Scry activity as unprotected sex without touching the stored logs', () => {
    const logs = { '2026-12-14': { flow: 'heavy', cramps: 1, symptoms: [], painkillers: [], libido: null, ovulationTest: null, notes: '', unprotectedSex: false } };
    const shown = withScrySex(logs, { '2026-12-14': ['08:10'], '2026-12-20': ['21:00', '23:00'] });
    expect(shown['2026-12-14']).toMatchObject({ flow: 'heavy', cramps: 1, unprotectedSex: true, scrySexTimes: ['08:10'] });
    expect(shown['2026-12-20']).toMatchObject({ flow: 'none', unprotectedSex: true, scrySexTimes: ['21:00', '23:00'] });
    expect(logs['2026-12-14'].unprotectedSex).toBe(false);
    expect(withScrySex(logs, undefined)).toBe(logs);
  });
});

describe('linking', () => {
  async function scryDocument(passphrase, document, app = 'scry') {
    const salt = newSalt();
    const key = await deriveKey(passphrase, salt);
    return { version: 7, envelope: await encryptDocument(key, salt, document, app) };
  }

  it("links with Scry's passphrase, choosing the ligg activity", async () => {
    const remote = await scryDocument('scry passphrase', scry);
    const { link, copy } = await linkScry('scry passphrase', remote);
    expect(link.activityId).toBe('a-sex');
    expect(copy.times).toEqual({ '2026-12-14': ['08:10', '22:45'] });
    expect((await refreshScry({ ...link, activityId: 'a-coffee' }, remote)).times).toEqual({ '2026-12-14': ['08:00'], '2026-12-15': ['08:00'] });
  });

  it("refuses a wrong passphrase, a Tide document, and nothing synced", async () => {
    await expect(linkScry('wrong', await scryDocument('scry passphrase', scry))).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(linkScry('same', await scryDocument('same', scry, 'tide'))).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(linkScry('same', null)).rejects.toBeInstanceOf(NothingInScryError);
  });

  it('keeps the link on this device until it is forgotten', async () => {
    expect(await loadScryLink()).toBeNull();
    const { link, copy } = await linkScry('scry passphrase', await scryDocument('scry passphrase', scry));
    await saveScryLink(link, copy);
    expect((await loadScryLink()).copy).toEqual(copy);
    await forgetScryLink();
    expect(await loadScryLink()).toBeNull();
  });
});
