import { useState } from 'react';
import { todayIso } from './dates.js';
import { parseData } from './storage.js';
import { WrongPassphraseError, decryptDocument, deriveKey, encryptDocument, fromBase64, isEnvelope, toBase64 } from './sync/crypto.js';
import { APP } from './sync/engine.js';
import SyncSettings from './SyncSettings.jsx';
import ScryLinkSettings from './ScryLinkSettings.jsx';

const SETTING_LABELS = {
  cycleLength: 'Default cycle length',
  periodLength: 'Default period length',
  lutealLength: 'Days from ovulation to next period',
};

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// Whether the app is using each setting right now, or a value measured from the logged periods instead.
function describeSettingUse(prediction) {
  const basedOnCycles = prediction?.basedOnCycles ?? 0;
  const basedOnPeriods = prediction?.basedOnPeriods ?? 0;
  return {
    cycleLength:
      basedOnCycles > 0
        ? { isOverridden: true, text: `Not used: your logs give ${plural(prediction.cycleLength, 'day')}, averaged over ${plural(basedOnCycles, 'cycle')}.` }
        : { isOverridden: false, text: 'In use until a full cycle is logged (two period starts).' },
    periodLength:
      basedOnPeriods > 0
        ? { isOverridden: true, text: `Not used: your logs give ${plural(prediction.periodLength, 'day')}, averaged over ${plural(basedOnPeriods, 'period')}.` }
        : { isOverridden: false, text: 'In use until a finished period is logged.' },
    lutealLength: describeLutealLengthUse(prediction),
  };
}

// Luteal length is measured from cycles with a positive ovulation test followed by a logged period.
function describeLutealLengthUse(prediction) {
  const measured = prediction?.measuredLutealLengths ?? [];
  if (prediction?.isLutealLengthMeasured)
    return { isOverridden: true, text: `Not used: your ovulation tests give ${plural(prediction.lutealLength, 'day')}, averaged over ${plural(measured.length, 'cycle')}.` };
  if (measured.length === 1)
    return { isOverridden: false, text: `In use: your ovulation tests measured ${plural(measured[0], 'day')} in 1 cycle. One more measured cycle replaces this.` };
  return { isOverridden: false, text: 'In use until two cycles each have a positive ovulation test followed by a logged period.' };
}

export default function Settings({ data, prediction, onReplace, sync, scryLink, startSyncSetup }) {
  const [importMessages, setImportMessages] = useState([]);
  const [lockedImport, setLockedImport] = useState(null); // an encrypted file waiting for its passphrase
  const settingUse = describeSettingUse(prediction);

  function updateSetting(name, valueText) {
    const value = Number(valueText);
    if (!Number.isInteger(value) || value < 1 || value > 90) return;
    onReplace({ ...data, settings: { ...data.settings, [name]: value } });
  }

  // Exports are encrypted with the sync passphrase, so a backup file left lying around is as unreadable as the
  // server's copy.
  async function exportData() {
    const { key, salt } = sync.credentials();
    const envelope = await encryptDocument(key, salt, data, APP);
    const blob = new Blob([JSON.stringify({ app: APP, ...envelope }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `tide-backup-${todayIso()}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function importData(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setLockedImport(null);
    try {
      const json = JSON.parse(await file.text());
      if (!isEnvelope(json)) return replaceWith(json, file.name);
      if (json.app !== undefined && json.app !== APP) throw new Error(`this is a backup from ${json.app}, not Tide.`);
      const own = sync.credentials();
      if (own && toBase64(own.salt) === json.salt) return replaceWith(await decryptDocument(own.key, json, APP), file.name);
      setImportMessages([]);
      setLockedImport({ envelope: json, name: file.name });
    } catch (error) {
      setImportMessages([`Could not read "${file.name}": ${error.message}`]);
    }
  }

  async function unlockImport(passphrase) {
    const key = await deriveKey(passphrase, fromBase64(lockedImport.envelope.salt));
    const document = await decryptDocument(key, lockedImport.envelope, APP);
    const { name } = lockedImport;
    setLockedImport(null);
    replaceWith(document, name);
  }

  function replaceWith(json, fileName) {
    try {
      const { data: imported, errors } = parseData(json);
      const dayCount = Object.keys(imported.logs).length;
      if (!confirm(`Replace your current data with ${dayCount} logged days from "${fileName}"?`)) return;
      onReplace(imported);
      setImportMessages([`Imported ${dayCount} days.`, ...errors.map((error) => `Skipped ${error}`)]);
    } catch (error) {
      setImportMessages([`Could not read "${fileName}": ${error.message}`]);
    }
  }

  return (
    <details className="settings" open={startSyncSetup || undefined}>
      <summary>Settings and data</summary>
      <SyncSettings sync={sync} startSetup={startSyncSetup} />
      <ScryLinkSettings scryLink={scryLink} sync={sync} />
      {Object.entries(SETTING_LABELS).map(([name, label]) => (
        <div key={name} className={`setting ${settingUse[name].isOverridden ? 'is-overridden' : ''}`}>
          <label>
            {label}
            <input
              type="number"
              min={1}
              max={90}
              value={data.settings[name]}
              onChange={(e) => updateSetting(name, e.target.value)}
            />
          </label>
          <p className="setting-use">{settingUse[name].text}</p>
        </div>
      ))}
      <h3>Backups</h3>
      <p className="hint">
        {sync.isOn
          ? 'Your data is stored in this browser and synced, encrypted, to your other devices. Exports are encrypted with your sync passphrase: keep it, or they cannot be opened.'
          : 'Your data is stored only in this browser. Exports are encrypted with your sync passphrase, so turn on sync to export.'}
      </p>
      <div className="data-actions">
        <button onClick={exportData} disabled={!sync.isOn}>
          Export
        </button>
        <label className="button">
          Import
          <input type="file" accept="application/json,.json" onChange={importData} hidden />
        </label>
      </div>
      {lockedImport && (
        <UnlockForm name={lockedImport.name} onUnlock={unlockImport} onCancel={() => setLockedImport(null)} />
      )}
      {importMessages.length > 0 && (
        <ul className="import-messages">
          {importMessages.map((message, i) => (
            <li key={i}>{message}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

// Asks for the passphrase an encrypted backup was made with, when it is not this device's sync passphrase.
function UnlockForm({ name, onUnlock, onCancel }) {
  const [passphrase, setPassphrase] = useState('');
  const [problem, setProblem] = useState(null);
  const [isWorking, setIsWorking] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setIsWorking(true);
    try {
      await onUnlock(passphrase);
    } catch (error) {
      setProblem(error instanceof WrongPassphraseError ? 'That passphrase does not open this file.' : error.message);
      setIsWorking(false);
    }
  }

  return (
    <form className="passphrase-form" onSubmit={submit}>
      <p className="hint">"{name}" is encrypted. Enter the sync passphrase it was exported with.</p>
      <label>
        Passphrase
        <input type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoFocus />
      </label>
      <div className="sync-actions">
        <button type="submit" disabled={isWorking}>{isWorking ? 'Opening…' : 'Open'}</button>
        <button type="button" className="quiet" onClick={onCancel} disabled={isWorking}>Cancel</button>
      </div>
      {problem && <p className="warning">{problem}</p>}
    </form>
  );
}
