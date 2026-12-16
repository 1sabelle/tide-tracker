import { useCallback, useEffect, useMemo, useState } from 'react';
import { isEmptyLog, logPastPeriod, predictCycles } from './cycle.js';
import { todayIso } from './dates.js';
import { saveData } from './storage.js';
import { recordChanges } from './sync/changes.js';
import { useSync } from './useSync.js';
import { useScryLink } from './useScryLink.js';
import { withScrySex } from './scryLink.js';
import Summary from './Summary.jsx';
import Calendar from './Calendar.jsx';
import DayEditor from './DayEditor.jsx';
import DayNotes from './DayNotes.jsx';
import History from './History.jsx';
import PregnancyChance from './PregnancyChance.jsx';
import Patterns from './Patterns.jsx';
import Settings from './Settings.jsx';
import Starfield from './Starfield.jsx';
import { leaveForSister } from './handoff.js';

const SISTER_URL = import.meta.env.DEV ? 'http://localhost:5174' : 'https://scry.belle.fyi';

// initialData is read from storage before the first render (see main.jsx). startSyncSetup is true right after
// signing in during sync setup.
export default function App({ initialData, startSyncSetup = false }) {
  const [data, setData] = useState(initialData);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [saveFailed, setSaveFailed] = useState(false);
  const sync = useSync(data, setData);
  const today = todayIso();

  useEffect(() => {
    let current = true;
    saveData(data).then((saved) => current && setSaveFailed(!saved));
    return () => {
      current = false;
    };
  }, [data]);

  // Every edit goes through here, so sync knows what changed and when. Data from sync uses setData directly.
  const change = useCallback((makeNext) => {
    setData((current) => recordChanges(current, makeNext(current), Date.now()));
  }, []);

  const prediction = useMemo(() => predictCycles(data.logs, data.settings, today), [data, today]);
  const scryLink = useScryLink();
  // The logs as shown, with the Scry activity counted as unprotected sex. Edits and exports use data.logs.
  const shownLogs = useMemo(() => withScrySex(data.logs, scryLink.copy?.times), [data.logs, scryLink.copy]);

  function updateDayLog(date, dayLog) {
    change((current) => {
      const logs = { ...current.logs };
      if (isEmptyLog(dayLog)) delete logs[date];
      else logs[date] = dayLog;
      return { ...current, logs };
    });
  }

  function addPastPeriod(start, end, flow) {
    change((current) => ({ ...current, logs: logPastPeriod(current.logs, start, end, flow) }));
  }

  function replaceData(next) {
    change(() => next);
  }

  return (
    <div className="app">
      <Starfield />
      <header>
        <h1>
          <img className="wordmark" src="/tide-wordmark.svg" alt="Tide" width={83} height={40} />
        </h1>
        <a className="sister" href={`${SISTER_URL}/?from=tide`} onClick={leaveForSister}>
          <img className="wordmark" src="/scry-wordmark.svg" alt="Scry" width={45} height={28} />
        </a>
        {saveFailed && <p className="warning">Could not save to browser storage. Turn on sync or export your data to keep it.</p>}
      </header>
      <Summary prediction={prediction} today={today} />
      <main className="layout">
        <Calendar
          logs={shownLogs}
          prediction={prediction}
          today={today}
          selectedDate={selectedDate}
          onSelect={setSelectedDate}
        />
        <DayEditor
          key={selectedDate}
          date={selectedDate}
          dayLog={data.logs[selectedDate]}
          scrySexTimes={scryLink.copy?.times[selectedDate]}
          onChange={(dayLog) => updateDayLog(selectedDate, dayLog)}
        />
        <DayNotes
          key={`notes-${selectedDate}`}
          date={selectedDate}
          dayLog={data.logs[selectedDate]}
          onChange={(dayLog) => updateDayLog(selectedDate, dayLog)}
        />
      </main>
      <PregnancyChance
        logs={shownLogs}
        prediction={prediction}
        today={today}
        selectedDate={selectedDate}
        onSelect={setSelectedDate}
      />
      <Patterns logs={data.logs} prediction={prediction} today={today} />
      <History logs={data.logs} prediction={prediction} today={today} onAddPastPeriod={addPastPeriod} />
      <Settings data={data} prediction={prediction} onReplace={replaceData} sync={sync} scryLink={scryLink} startSyncSetup={startSyncSetup} />
      <footer>
        Predictions are estimates (ovulation the day after a positive ovulation test, otherwise about{' '}
        {prediction?.lutealLength ?? data.settings.lutealLength} days before the next period). They are not reliable for
        contraception.
      </footer>
    </div>
  );
}
