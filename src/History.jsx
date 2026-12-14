import { CRAMP_LEVELS, measureCycles } from './cycle.js';
import { addDays, daysBetween, formatShort } from './dates.js';
import { isPlausibleLutealLength } from './ovulation.js';
import PastPeriodForm from './PastPeriodForm.jsx';

function strongestCrampsDuring(period, logs) {
  let strongest = 0;
  for (let date = period.start; date <= period.end; date = addDays(date, 1)) {
    strongest = Math.max(strongest, logs[date]?.cramps ?? 0);
  }
  return strongest;
}

function heavyDaysDuring(period, logs) {
  let heavyDays = 0;
  for (let date = period.start; date <= period.end; date = addDays(date, 1)) {
    if (logs[date]?.flow === 'heavy') heavyDays++;
  }
  return heavyDays;
}

function describeLutealPhase(cycle) {
  if (!cycle) return '';
  if (cycle.hasSeveralSurges) return 'unclear (several surges)';
  if (cycle.measuredLutealLength === null) return '';
  const days = `${cycle.measuredLutealLength} days`;
  return isPlausibleLutealLength(cycle.measuredLutealLength) ? days : `${days} (ignored)`;
}

// From a positive test it is the likely days after the surge; otherwise it is counted back from the next period.
function describeOvulation(cycle) {
  if (!cycle) return '';
  const days =
    cycle.ovulationLatest === cycle.ovulationEarliest
      ? formatShort(cycle.ovulationEarliest)
      : `${formatShort(cycle.ovulationEarliest)} to ${formatShort(cycle.ovulationLatest)}`;
  return cycle.surgeStart ? days : `${days} (estimated)`;
}

export default function History({ logs, prediction, today, onAddPastPeriod }) {
  const periods = prediction?.periods ?? [];
  const cycleLengthByStart = Object.fromEntries(
    measureCycles(periods).map((cycle) => [cycle.start, cycle.length]),
  );
  const cycleByStart = Object.fromEntries((prediction?.cycles ?? []).map((cycle) => [cycle.start, cycle]));
  const newestFirstPeriods = [...periods].reverse();

  return (
    <details className="history collapsible" open>
      <summary>Past periods</summary>
      <PastPeriodForm today={today} onAdd={onAddPastPeriod} />
      {newestFirstPeriods.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Started</th>
              <th>Period</th>
              <th>Cycle</th>
              <th>Ovulation</th>
              <th>Luteal phase</th>
              <th>Heavy days</th>
              <th>Worst cramps</th>
            </tr>
          </thead>
          <tbody>
            {newestFirstPeriods.map((period) => (
              <tr key={period.start}>
                <td>{formatShort(period.start)}</td>
                <td>{daysBetween(period.start, period.end) + 1} days</td>
                <td>{cycleLengthByStart[period.start] ? `${cycleLengthByStart[period.start]} days` : 'current'}</td>
                <td>{describeOvulation(cycleByStart[period.start])}</td>
                <td>{describeLutealPhase(cycleByStart[period.start])}</td>
                <td>{heavyDaysDuring(period, logs)}</td>
                <td>{CRAMP_LEVELS[strongestCrampsDuring(period, logs)]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
