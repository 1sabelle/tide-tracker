import { EMPTY_DAY_LOG } from './cycle.js';
import { formatShort } from './dates.js';
import { NoteMark } from './DayMarks.jsx';

// The selected day's free-text notes. Kept apart from the day editor so it can sit under the calendar.
export default function DayNotes({ date, dayLog = EMPTY_DAY_LOG, onChange }) {
  const log = { ...EMPTY_DAY_LOG, ...dayLog };
  // The date in the id stops Firefox's tab restore from putting text typed for one day into another day's box:
  // it refills text boxes by id after a tab is unloaded or the browser restarts, and the refill saves as a change.
  const textareaId = `day-notes-${date}`;
  return (
    <section className="day-notes">
      <label htmlFor={textareaId}>
        Notes for {formatShort(date)} <NoteMark />
      </label>
      <textarea id={textareaId} rows={3} value={log.notes} onChange={(e) => onChange({ ...log, notes: e.target.value })} />
    </section>
  );
}
