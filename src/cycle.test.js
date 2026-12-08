import { describe, expect, it } from 'vitest';
import { classifyDay, DEFAULT_SETTINGS, findCycleContaining, findPeriods, logPastPeriod, predictCycles } from './cycle.js';
import { parseData } from './storage.js';

function bleeding(...dates) {
  return Object.fromEntries(dates.map((date) => [date, { flow: 'medium' }]));
}

describe('findPeriods', () => {
  it('groups consecutive bleeding days and tolerates one unlogged day', () => {
    const logs = bleeding('2026-01-01', '2026-01-02', '2026-01-04', '2026-01-29');
    expect(findPeriods(logs)).toEqual([
      { start: '2026-01-01', end: '2026-01-04' },
      { start: '2026-01-29', end: '2026-01-29' },
    ]);
  });

  it('ignores spotting', () => {
    expect(findPeriods({ '2026-01-01': { flow: 'spotting' } })).toEqual([]);
  });
});

describe('predictCycles', () => {
  it('returns null with no periods logged', () => {
    expect(predictCycles({}, DEFAULT_SETTINGS, '2026-01-10')).toBeNull();
  });

  it('uses default cycle length with a single period', () => {
    const logs = bleeding('2026-01-01', '2026-01-02', '2026-01-03');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-01-10');
    expect(prediction.cycleDay).toBe(10);
    expect(prediction.nextPeriod.start).toBe('2026-01-29');
    expect(prediction.periodLength).toBe(3);
    expect(prediction.upcomingFertility).toMatchObject({
      ovulationEarliest: '2026-01-15',
      ovulationLatest: '2026-01-15',
      fertileStart: '2026-01-10',
      fertileEnd: '2026-01-16',
    });
  });

  it('averages recent cycle lengths and gives an earliest/latest window', () => {
    // Cycles of 30 and 26 days -> average 28.
    const logs = bleeding('2026-01-01', '2026-01-31', '2026-02-26');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-01');
    expect(prediction.cycleLength).toBe(28);
    expect(prediction.basedOnCycles).toBe(2);
    expect(prediction.basedOnPeriods).toBe(3);
    expect(prediction.nextPeriod).toMatchObject({ start: '2026-03-26', earliest: '2026-03-24', latest: '2026-03-28' });
    expect(prediction.daysUntilNextPeriod).toBe(25);
  });

  it('ignores implausible cycle lengths from missed logging', () => {
    const logs = bleeding('2026-01-01', '2026-01-29', '2026-04-01');
    expect(predictCycles(logs, DEFAULT_SETTINGS, '2026-04-02').cycleLength).toBe(28);
  });

  it('does not count an ongoing period towards the average period length', () => {
    const logs = bleeding('2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-29');
    expect(predictCycles(logs, DEFAULT_SETTINGS, '2026-01-29').periodLength).toBe(4);
  });

  it('classifies calendar days', () => {
    const logs = bleeding('2026-01-01');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-01-05');
    expect(classifyDay('2026-01-01', prediction).isPeriod).toBe(true);
    expect(classifyDay('2026-01-15', prediction)).toMatchObject({ isOvulation: true, isFertile: true });
    expect(classifyDay('2026-01-29', prediction).isPredictedPeriod).toBe(true);
  });

  it('marks possible implantation 6 to 12 days after ovulation', () => {
    const logs = bleeding('2026-01-01');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-01-05');
    // Ovulation is 2026-01-15.
    expect(classifyDay('2026-01-20', prediction).isImplantation).toBe(false);
    expect(classifyDay('2026-01-21', prediction).isImplantation).toBe(true);
    expect(classifyDay('2026-01-27', prediction).isImplantation).toBe(true);
    expect(classifyDay('2026-01-28', prediction).isImplantation).toBe(false);
  });

  it('marks likely implantation 8 to 10 days after ovulation', () => {
    const logs = bleeding('2026-01-01');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-01-05');
    // Ovulation is 2026-01-15.
    expect(classifyDay('2026-01-22', prediction).isLikelyImplantation).toBe(false);
    expect(classifyDay('2026-01-23', prediction).isLikelyImplantation).toBe(true);
    expect(classifyDay('2026-01-25', prediction).isLikelyImplantation).toBe(true);
    expect(classifyDay('2026-01-26', prediction).isLikelyImplantation).toBe(false);
  });
});

describe('ongoing period', () => {
  // Two finished 4-day periods, then a period that started yesterday.
  const logs = bleeding(
    '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04',
    '2026-01-29', '2026-01-30', '2026-01-31', '2026-02-01',
    '2026-02-26',
  );

  it('predicts the rest of a period that is still going', () => {
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-02-27');
    expect(prediction.ongoingPeriod).toEqual({ start: '2026-02-26', end: '2026-03-01' });
    expect(classifyDay('2026-02-28', prediction).isPredictedPeriod).toBe(true);
    expect(classifyDay('2026-03-02', prediction).isPredictedPeriod).toBe(false);
  });

  it('predicts nothing more once the period has ended', () => {
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-05');
    expect(prediction.ongoingPeriod).toBeNull();
    expect(classifyDay('2026-02-28', prediction).isPredictedPeriod).toBe(false);
  });
});

describe('late periods', () => {
  it('moves later predictions to tomorrow while a period is late', () => {
    const logs = bleeding('2026-01-01');
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-02-02');
    expect(prediction.daysUntilNextPeriod).toBe(-4);
    const current = findCycleContaining('2026-02-02', prediction);
    expect(current.start).toBe('2026-01-01');
    expect(current.nextStartEarliest).toBe('2026-02-03');
    expect(prediction.cycles.find((c) => c.predictedPeriod).predictedPeriod.start).toBe('2026-02-03');
  });
});

describe('phase', () => {
  // One period on 2026-01-01, so ovulation is predicted on 2026-01-15.
  const logs = bleeding('2026-01-01', '2026-01-02', '2026-01-03');
  const phaseOn = (today) => predictCycles(logs, DEFAULT_SETTINGS, today).phase.name;
  const lastDayOfPhaseOn = (today) => predictCycles(logs, DEFAULT_SETTINGS, today).phase.lastDay;

  it('is menstrual while the period is ongoing', () => {
    expect(phaseOn('2026-01-03')).toBe('menstrual');
  });

  it('is follicular between the period and ovulation', () => {
    expect(phaseOn('2026-01-05')).toBe('follicular');
    expect(phaseOn('2026-01-13')).toBe('follicular');
  });

  it('is ovulatory from the day before to the day after ovulation', () => {
    expect(phaseOn('2026-01-14')).toBe('ovulatory');
    expect(phaseOn('2026-01-16')).toBe('ovulatory');
  });

  it('is luteal after ovulation, also while the next period is late', () => {
    expect(phaseOn('2026-01-17')).toBe('luteal');
    expect(phaseOn('2026-02-02')).toBe('luteal');
  });

  it('predicts the last day of each phase', () => {
    // With no finished period yet, the period length is the 5-day default.
    expect(lastDayOfPhaseOn('2026-01-03')).toBe('2026-01-05');
    expect(lastDayOfPhaseOn('2026-01-05')).toBe('2026-01-13');
    expect(lastDayOfPhaseOn('2026-01-14')).toBe('2026-01-16');
    expect(lastDayOfPhaseOn('2026-01-17')).toBe('2026-01-28');
  });
});

describe('ovulation tests', () => {
  const positive = { ovulationTest: 'positive' };
  const negative = { ovulationTest: 'negative' };

  it('places ovulation one to two days after the first positive test of this cycle', () => {
    // The calendar estimate would be 2026-01-15.
    const logs = { ...bleeding('2026-01-01'), '2026-01-18': negative, '2026-01-19': positive, '2026-01-20': positive };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-01-20');
    expect(findCycleContaining('2026-01-20', prediction)).toMatchObject({
      surgeStart: '2026-01-19',
      ovulationEarliest: '2026-01-20',
      ovulationLatest: '2026-01-21',
      fertileStart: '2026-01-15',
      fertileEnd: '2026-01-22',
      implantationStart: '2026-01-26',
      implantationEnd: '2026-02-02',
      likelyImplantationStart: '2026-01-28',
      likelyImplantationEnd: '2026-01-31',
    });
    expect(classifyDay('2026-01-21', prediction).isOvulation).toBe(true);
    expect(classifyDay('2026-01-22', prediction).isOvulation).toBe(false);
  });

  it('counts the ovulatory phase from the day before the first to the day after the last possible ovulation day', () => {
    const logs = { ...bleeding('2026-01-01'), '2026-01-19': positive };
    const phaseOn = (today) => predictCycles(logs, DEFAULT_SETTINGS, today).phase;
    expect(phaseOn('2026-01-18').name).toBe('follicular');
    expect(phaseOn('2026-01-19')).toEqual({ name: 'ovulatory', lastDay: '2026-01-22' });
    expect(phaseOn('2026-01-23').name).toBe('luteal');
  });

  it('keeps the calendar estimate when the tests show several surges', () => {
    const logs = { ...bleeding('2026-01-01'), '2026-01-10': positive, '2026-01-11': negative, '2026-01-19': positive };
    const cycle = findCycleContaining('2026-01-19', predictCycles(logs, DEFAULT_SETTINGS, '2026-01-20'));
    expect(cycle).toMatchObject({ surgeStart: null, hasSeveralSurges: true, ovulationEarliest: '2026-01-15', ovulationLatest: '2026-01-15' });
  });

  it('keeps the default luteal length after only one measured cycle', () => {
    // Surge 2026-01-16, ovulation 2026-01-17, next period 2026-01-29: a 12-day luteal phase.
    const logs = { ...bleeding('2026-01-01', '2026-01-29'), '2026-01-16': positive };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-02-05');
    expect(prediction.measuredLutealLengths).toEqual([12]);
    expect(prediction.isLutealLengthMeasured).toBe(false);
    expect(prediction.lutealLength).toBe(14);
  });

  it('learns luteal length from two measured cycles and predicts later ovulation with it', () => {
    const logs = { ...bleeding('2026-01-01', '2026-01-29', '2026-02-26'), '2026-01-16': positive, '2026-02-13': positive };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-01');
    expect(prediction.lutealLength).toBe(12);
    // Next period 2026-03-26, so ovulation 12 days before it.
    expect(findCycleContaining('2026-03-01', prediction).ovulationEarliest).toBe('2026-03-14');
  });

  it('counts the next period from ovulation, shifting the cycle-length spread with it, until luteal length is measured', () => {
    // Cycles of 30 and 26 days: the calendar estimate would be 2026-03-26, could start 2026-03-24 to 2026-03-28.
    const logs = { ...bleeding('2026-01-01', '2026-01-31', '2026-02-26'), '2026-03-16': positive };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-18');
    // Ovulation 2026-03-17, plus the 14-day default luteal length.
    expect(prediction.nextPeriod).toMatchObject({ start: '2026-03-31', earliest: '2026-03-29', latest: '2026-04-02' });
    expect(prediction.daysUntilNextPeriod).toBe(13);
    expect(prediction.phase).toEqual({ name: 'ovulatory', lastDay: '2026-03-19' });
    expect(classifyDay('2026-03-31', prediction).isPredictedPeriod).toBe(true);
    expect(classifyDay('2026-03-26', prediction).isPredictedPeriod).toBe(false);
    // The cycle after it moves along.
    expect(findCycleContaining('2026-04-28', prediction).start).toBe('2026-04-28');
  });

  it('counts the next period from ovulation within the measured luteal lengths once they are learned', () => {
    // Luteal phases of 12 and 13 days, averaged to 13.
    const logs = {
      ...bleeding('2026-01-01', '2026-01-29', '2026-02-26'),
      '2026-01-16': positive,
      '2026-02-12': positive,
      '2026-03-16': positive,
    };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-18');
    // Ovulation 2026-03-17.
    expect(prediction.nextPeriod).toMatchObject({ start: '2026-03-30', earliest: '2026-03-29', latest: '2026-03-30' });
  });

  it('keeps the calendar estimate for the next period when the tests show several surges', () => {
    const logs = { ...bleeding('2026-01-01'), '2026-01-10': positive, '2026-01-11': negative, '2026-01-19': positive };
    expect(predictCycles(logs, DEFAULT_SETTINGS, '2026-01-20').nextPeriod.start).toBe('2026-01-29');
  });

  it('does not learn from implausible luteal phases', () => {
    // Surges two days before each period: a 1-day luteal phase, more likely a missed log than real.
    const logs = { ...bleeding('2026-01-01', '2026-01-29', '2026-02-26'), '2026-01-27': positive, '2026-02-24': positive };
    const prediction = predictCycles(logs, DEFAULT_SETTINGS, '2026-03-01');
    expect(prediction.measuredLutealLengths).toEqual([]);
    expect(prediction.lutealLength).toBe(14);
  });
});

describe('logPastPeriod', () => {
  it('fills the range and keeps what was already logged', () => {
    const logs = {
      '2026-01-02': { flow: 'heavy', cramps: 3, symptoms: [], notes: 'bad day' },
      '2026-01-03': { flow: 'none', cramps: 1, symptoms: ['acne'], notes: '' },
    };
    const updated = logPastPeriod(logs, '2026-01-01', '2026-01-04', 'medium');
    expect(Object.keys(updated).sort()).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
    expect(updated['2026-01-01'].flow).toBe('medium');
    expect(updated['2026-01-02']).toEqual(logs['2026-01-02']);
    expect(updated['2026-01-03']).toMatchObject({ flow: 'medium', cramps: 1, symptoms: ['acne'] });
    expect(findPeriods(updated)).toEqual([{ start: '2026-01-01', end: '2026-01-04' }]);
  });
});

describe('parseData', () => {
  it('keeps logged painkillers and reports unknown ones', () => {
    const { data, errors } = parseData({
      logs: { '2026-01-01': { painkillers: ['ibuprofen'] }, '2026-01-02': { painkillers: ['aspirin'] } },
    });
    expect(data.logs['2026-01-01'].painkillers).toEqual(['ibuprofen']);
    expect(data.logs['2026-01-02']).toBeUndefined();
    expect(errors).toEqual(['2026-01-02: painkiller "aspirin" is not one of ibuprofen, paracetamol.']);
  });

  it('loads days saved with a mood and leaves the mood out', () => {
    const { data, errors } = parseData({ logs: { '2026-01-01': { flow: 'light', mood: 'sad' } } });
    expect(errors).toEqual([]);
    expect(data.logs['2026-01-01'].flow).toBe('light');
    expect(data.logs['2026-01-01']).not.toHaveProperty('mood');
  });

  it('keeps logged libido and reports unknown levels', () => {
    const { data, errors } = parseData({ logs: { '2026-01-01': { libido: 'high' }, '2026-01-02': { libido: 'medium' } } });
    expect(data.logs['2026-01-01'].libido).toBe('high');
    expect(data.logs['2026-01-02']).toBeUndefined();
    expect(errors).toEqual(['2026-01-02: libido "medium" is not one of low, high.']);
  });

  it('keeps logged ovulation test results and reports unknown ones', () => {
    const { data, errors } = parseData({
      logs: { '2026-01-01': { ovulationTest: 'positive' }, '2026-01-02': { ovulationTest: 'faint' } },
    });
    expect(data.logs['2026-01-01'].ovulationTest).toBe('positive');
    expect(data.logs['2026-01-02']).toBeUndefined();
    expect(errors).toEqual(['2026-01-02: ovulationTest "faint" is not one of negative, positive.']);
  });

  it('reports every invalid entry and keeps the valid ones', () => {
    const { data, errors } = parseData({
      logs: {
        '2026-01-01': { flow: 'heavy', cramps: 2 },
        '2026-13-01': { flow: 'light' },
        '2026-01-02': { flow: 'lots', cramps: 9 },
      },
    });
    expect(Object.keys(data.logs)).toEqual(['2026-01-01']);
    expect(errors).toHaveLength(3);
    expect(errors[0]).toContain('"2026-13-01"');
  });
});
