import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_DATA, closeTideDatabase, forgetSyncKey, loadData, loadSyncKey, parseData, saveData, saveSyncKey } from './storage.js';

function memoryStorage(items = {}) {
  const map = new Map(Object.entries(items));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    items: () => Object.fromEntries(map),
  };
}

const oldData = { logs: { '2026-11-01': { flow: 'heavy', cramps: 2 } }, settings: { cycleLength: 30 } };

beforeEach(() => {
  closeTideDatabase();
  globalThis.indexedDB = new IDBFactory();
});

describe('loadData and saveData', () => {
  it('starts empty', async () => {
    expect(await loadData(memoryStorage())).toBe(EMPTY_DATA);
  });

  it('reads back what it saved', async () => {
    const data = parseData(oldData).data;
    expect(await saveData(data, memoryStorage())).toBe(true);
    expect(await loadData(memoryStorage())).toEqual(data);
  });

  it('moves data from localStorage into IndexedDB and keeps the old copy aside', async () => {
    const storage = memoryStorage({ 'mtracker.v1': JSON.stringify(oldData) });
    const data = await loadData(storage);
    expect(data.logs['2026-11-01']).toMatchObject({ flow: 'heavy', cramps: 2, updatedAt: 0 });
    expect(data.settings.cycleLength).toBe(30);
    expect(storage.items()).toEqual({ 'mtracker.v1.migrated': JSON.stringify(oldData) });
    // The next load reads IndexedDB, even with localStorage now empty.
    expect(await loadData(memoryStorage())).toEqual(data);
  });

  it('leaves localStorage untouched when the copy fails', async () => {
    const storage = memoryStorage({ 'mtracker.v1': JSON.stringify(oldData) });
    const realOpen = indexedDB.open.bind(indexedDB);
    let opened;
    indexedDB.open = (...args) => {
      const request = realOpen(...args);
      request.addEventListener('success', () => {
        opened = request.result;
        opened.transaction = () => {
          throw new Error('disk full');
        };
      });
      return request;
    };
    const data = await loadData(storage).catch(() => 'threw');
    expect(storage.items()).toEqual({ 'mtracker.v1': JSON.stringify(oldData) });
    expect(data).not.toBe('threw');
  });

  it('falls back to localStorage when IndexedDB is not available', async () => {
    delete globalThis.indexedDB;
    const storage = memoryStorage({ 'mtracker.v1': JSON.stringify(oldData) });
    expect((await loadData(storage)).logs['2026-11-01'].flow).toBe('heavy');
    const data = parseData({ logs: {} }).data;
    expect(await saveData(data, storage)).toBe(true);
    expect(JSON.parse(storage.getItem('mtracker.v1')).logs).toEqual({});
  });

  it('keeps unreadable localStorage data aside', async () => {
    const storage = memoryStorage({ 'mtracker.v1': '{not json' });
    expect(await loadData(storage)).toBe(EMPTY_DATA);
    expect(storage.getItem('mtracker.v1.corrupt')).toBe('{not json');
    expect(storage.getItem('mtracker.v1')).toBe('{not json');
  });
});

describe('sync key', () => {
  it('stores a key that cannot be read out, and forgets it', async () => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const salt = new Uint8Array([1, 2, 3]);
    await saveSyncKey({ key, salt });
    const stored = await loadSyncKey();
    expect(stored.salt).toEqual(salt);
    expect(stored.key.extractable).toBe(false);
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, stored.key, new Uint8Array([1]));
    await forgetSyncKey();
    expect(await loadSyncKey()).toBeUndefined();
  });
});

describe('parseData', () => {
  it('keeps the times and tombstones sync needs', () => {
    const { data, errors } = parseData({
      logs: { '2026-11-01': { flow: 'light', updatedAt: 123 } },
      settings: { cycleLength: 29, updatedAt: 456 },
      tombstones: { 'log:2026-10-30': 789 },
    });
    expect(errors).toEqual([]);
    expect(data.logs['2026-11-01'].updatedAt).toBe(123);
    expect(data.settings).toEqual({ cycleLength: 29, periodLength: 5, lutealLength: 14, updatedAt: 456 });
    expect(data.tombstones).toEqual({ 'log:2026-10-30': 789 });
  });

  it('gives data from before sync time 0 and no tombstones', () => {
    const { data } = parseData(oldData);
    expect(data.logs['2026-11-01'].updatedAt).toBe(0);
    expect(data.settings.updatedAt).toBe(0);
    expect(data.tombstones).toEqual({});
  });

  it('skips tombstones that are not valid', () => {
    const { data, errors } = parseData({ logs: {}, tombstones: { 'log:2026-11-01': 5, 'log:nonsense': 5, 'habit:x': 5, 'log:2026-11-02': -1 } });
    expect(data.tombstones).toEqual({ 'log:2026-11-01': 5 });
    expect(errors).toHaveLength(3);
  });

  it('treats an invalid time as before sync', () => {
    expect(parseData({ logs: { '2026-11-01': { flow: 'light', updatedAt: 'yesterday' } } }).data.logs['2026-11-01'].updatedAt).toBe(0);
  });
});
