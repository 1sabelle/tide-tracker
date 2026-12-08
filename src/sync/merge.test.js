import { describe, expect, it } from 'vitest';
import { mergeData, sameData } from './merge.js';

const settings = (updatedAt, cycleLength = 28) => ({ cycleLength, periodLength: 5, lutealLength: 14, updatedAt });
const day = (flow, updatedAt) => ({ flow, cramps: 0, symptoms: [], painkillers: [], libido: null, ovulationTest: null, notes: '', unprotectedSex: false, updatedAt });
const data = (logs = {}, tombstones = {}, settingsTime = 0) => ({ logs, settings: settings(settingsTime), tombstones });

describe('mergeData', () => {
  it('keeps days logged on either device', () => {
    const merged = mergeData(data({ '2026-11-01': day('light', 10) }), data({ '2026-11-02': day('heavy', 20) }));
    expect(Object.keys(merged.logs)).toEqual(['2026-11-01', '2026-11-02']);
  });

  it('takes the newer edit of the same day, whichever side it is on', () => {
    const older = data({ '2026-11-01': day('light', 10) });
    const newer = data({ '2026-11-01': day('heavy', 20) });
    expect(mergeData(older, newer).logs['2026-11-01'].flow).toBe('heavy');
    expect(mergeData(newer, older).logs['2026-11-01'].flow).toBe('heavy');
  });

  it('removes a day cleared on another device after its last edit', () => {
    const local = data({ '2026-11-01': day('light', 10) });
    const remote = data({}, { 'log:2026-11-01': 20 });
    const merged = mergeData(local, remote);
    expect(merged.logs).toEqual({});
    expect(merged.tombstones).toEqual({ 'log:2026-11-01': 20 });
  });

  it('keeps a day edited after it was cleared elsewhere', () => {
    const local = data({ '2026-11-01': day('light', 30) });
    const remote = data({}, { 'log:2026-11-01': 20 });
    expect(mergeData(local, remote).logs['2026-11-01'].flow).toBe('light');
    expect(mergeData(remote, local).logs['2026-11-01'].flow).toBe('light');
  });

  it('lets the clearing win when it happened at the same moment as the edit', () => {
    const local = data({ '2026-11-01': day('light', 20) });
    const remote = data({}, { 'log:2026-11-01': 20 });
    expect(mergeData(local, remote).logs).toEqual({});
  });

  it('keeps the later time for tombstones on both sides', () => {
    const merged = mergeData(data({}, { 'log:2026-11-01': 10, 'log:2026-11-02': 40 }), data({}, { 'log:2026-11-01': 30 }));
    expect(merged.tombstones).toEqual({ 'log:2026-11-01': 30, 'log:2026-11-02': 40 });
  });

  it('takes the newer settings as one unit', () => {
    const local = { ...data(), settings: settings(10, 30) };
    const remote = { ...data(), settings: settings(20, 26) };
    expect(mergeData(local, remote).settings).toEqual(settings(20, 26));
  });

  it('treats data from before sync (no times) as older than any edit', () => {
    const beforeSync = data({ '2026-11-01': day('medium', 0) });
    const edited = data({ '2026-11-01': day('heavy', 1) });
    expect(mergeData(beforeSync, edited).logs['2026-11-01'].flow).toBe('heavy');
  });

  it('gives the same result on both devices when times are equal', () => {
    const first = data({ '2026-11-01': day('light', 10) });
    const second = data({ '2026-11-01': day('heavy', 10) });
    expect(sameData(mergeData(first, second), mergeData(second, first))).toBe(true);
  });

  it('changes nothing when merged with itself', () => {
    const copy = data({ '2026-11-01': day('light', 10) }, { 'log:2026-10-01': 5 }, 3);
    expect(sameData(mergeData(copy, copy), copy)).toBe(true);
  });
});

describe('sameData', () => {
  it('ignores key order', () => {
    expect(sameData({ a: 1, b: { c: 2, d: [1, 2] } }, { b: { d: [1, 2], c: 2 }, a: 1 })).toBe(true);
    expect(sameData({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});
