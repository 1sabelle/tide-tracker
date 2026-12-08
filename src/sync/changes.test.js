import { describe, expect, it } from 'vitest';
import { logPastPeriod } from '../cycle.js';
import { EMPTY_DATA } from '../storage.js';
import { recordChanges, stampEverything } from './changes.js';

const day = (changes = {}) => ({ flow: 'none', cramps: 0, symptoms: [], painkillers: [], libido: null, ovulationTest: null, notes: '', unprotectedSex: false, updatedAt: 0, ...changes });

const before = {
  logs: { '2026-11-01': day({ flow: 'medium', updatedAt: 100 }), '2026-11-02': day({ flow: 'light', updatedAt: 100 }) },
  settings: { cycleLength: 28, periodLength: 5, lutealLength: 14, updatedAt: 100 },
  tombstones: { 'log:2026-10-01': 50 },
};

describe('recordChanges', () => {
  it('returns the same data when nothing changed', () => {
    expect(recordChanges(before, before, 500)).toBe(before);
  });

  it('stamps an edited day and leaves the others alone', () => {
    const edited = { ...before, logs: { ...before.logs, '2026-11-01': { ...before.logs['2026-11-01'], cramps: 2 } } };
    const result = recordChanges(before, edited, 500);
    expect(result.logs['2026-11-01']).toMatchObject({ cramps: 2, updatedAt: 500 });
    expect(result.logs['2026-11-02']).toBe(before.logs['2026-11-02']);
    expect(result.settings).toBe(before.settings);
  });

  it('stamps a new day', () => {
    const added = { ...before, logs: { ...before.logs, '2026-11-03': day({ flow: 'light' }) } };
    expect(recordChanges(before, added, 500).logs['2026-11-03'].updatedAt).toBe(500);
  });

  it('records a cleared day as a tombstone', () => {
    const { '2026-11-02': cleared, ...logs } = before.logs;
    const result = recordChanges(before, { ...before, logs }, 500);
    expect(result.logs['2026-11-02']).toBeUndefined();
    expect(result.tombstones).toEqual({ 'log:2026-10-01': 50, 'log:2026-11-02': 500 });
  });

  it('removes the tombstone when a cleared day is logged again', () => {
    const relogged = { ...before, logs: { ...before.logs, '2026-10-01': day({ flow: 'heavy' }) } };
    const result = recordChanges(before, relogged, 500);
    expect(result.tombstones).toEqual({});
    expect(result.logs['2026-10-01'].updatedAt).toBe(500);
  });

  it('stamps the settings only when a value changed', () => {
    const changed = recordChanges(before, { ...before, settings: { ...before.settings, cycleLength: 30 } }, 500);
    expect(changed.settings).toEqual({ cycleLength: 30, periodLength: 5, lutealLength: 14, updatedAt: 500 });
    const same = recordChanges(before, { ...before, settings: { ...before.settings } }, 500);
    expect(same.settings.updatedAt).toBe(100);
  });

  it('stamps only the days a past period added', () => {
    const logs = logPastPeriod(before.logs, '2026-11-01', '2026-11-03', 'medium');
    const result = recordChanges(before, { ...before, logs }, 500);
    expect(result.logs['2026-11-01']).toBe(before.logs['2026-11-01']);
    expect(result.logs['2026-11-02']).toBe(before.logs['2026-11-02']);
    expect(result.logs['2026-11-03'].updatedAt).toBe(500);
  });

  it('keeps earlier tombstones when imported data replaces everything', () => {
    const imported = { logs: { '2026-12-01': day({ flow: 'light' }) }, settings: { ...EMPTY_DATA.settings }, tombstones: {} };
    const result = recordChanges(before, imported, 500);
    expect(result.tombstones).toEqual({ 'log:2026-10-01': 50, 'log:2026-11-01': 500, 'log:2026-11-02': 500 });
    expect(result.logs['2026-12-01'].updatedAt).toBe(500);
  });
});

describe('stampEverything', () => {
  it('stamps every day and the settings', () => {
    const result = stampEverything(before, 900);
    expect(Object.values(result.logs).map((dayLog) => dayLog.updatedAt)).toEqual([900, 900]);
    expect(result.settings.updatedAt).toBe(900);
    expect(result.tombstones).toBe(before.tombstones);
  });
});
