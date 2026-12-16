import { useState } from 'react';
import { PassphraseForm, formatAgo, useNow } from './SyncSettings.jsx';

// The "Show Scry in Tide" block in "Settings and data". scryLink comes from useScryLink, sync from useSync (for
// signing in, which both share).
export default function ScryLinkSettings({ scryLink, sync }) {
  const [isAsking, setIsAsking] = useState(false);
  const now = useNow(30_000);
  const { state, syncedAt, message } = scryLink.status;
  if (state === 'unavailable' || state === 'loading') return null;

  async function turnOn(passphrase) {
    await scryLink.turnOn(passphrase);
    setIsAsking(false);
  }

  async function turnOff() {
    if (!confirm('Stop showing Scry in Tide on this device? Nothing changes in Scry.')) return;
    await scryLink.turnOff();
  }

  const form = (intro) => (
    <PassphraseForm intro={intro} submitLabel="Link" onSubmit={turnOn} onCancel={state === 'off' ? () => setIsAsking(false) : undefined} />
  );
  const activities = scryLink.copy?.activities ?? [];

  return (
    <div className="sync scry-link">
      <h3>Show Scry in Tide</h3>
      {state === 'off' ? (
        isAsking ? (
          form("Enter Scry's sync passphrase. It is used once to unlock Scry's data on this device and is not stored.")
        ) : (
          <>
            <p className="hint">
              Count an activity you log in Scry, such as ligg, as unprotected sex here, with how many times and when.
              Tide only reads Scry, never changes it, and keeps just that activity's times.
            </p>
            <button onClick={() => setIsAsking(true)}>Link Scry</button>
          </>
        )
      ) : (
        <>
          <p className={`sync-status ${['linked', 'refreshing'].includes(state) ? '' : 'is-problem'}`}>
            {describeLinkStatus(state, syncedAt, now, message)}
          </p>
          {state === 'signed-out' && (
            <div className="sync-actions">
              <button onClick={() => sync.signIn()}>Sign in again</button>
            </div>
          )}
          {state === 'wrong-passphrase' && form("Scry's passphrase may have been changed. Enter the current one.")}
          {activities.length > 0 && (
            <label className="scry-activity">
              Scry activity that counts as unprotected sex
              <select value={scryLink.activityId ?? ''} onChange={(e) => scryLink.chooseActivity(e.target.value || null)}>
                <option value="">None</option>
                {activities
                  .filter((activity) => !activity.archived || activity.id === scryLink.activityId)
                  .map((activity) => (
                    <option key={activity.id} value={activity.id}>{activity.name}</option>
                  ))}
              </select>
            </label>
          )}
          <div className="sync-actions">
            {state !== 'wrong-passphrase' && (
              <button onClick={() => scryLink.refresh()} disabled={state === 'refreshing'}>Read Scry now</button>
            )}
            <button className="quiet" onClick={turnOff}>Unlink Scry on this device</button>
          </div>
        </>
      )}
    </div>
  );
}

function describeLinkStatus(state, syncedAt, now, message) {
  const last = syncedAt ? ` Last read ${formatAgo(syncedAt, now)}.` : '';
  switch (state) {
    case 'refreshing':
      return 'Reading Scry…';
    case 'linked':
      return syncedAt ? `Linked. Scry read ${formatAgo(syncedAt, now)}.` : 'Reading Scry…';
    case 'offline':
      return 'Scry could not be read: the sync server cannot be reached.' + last;
    case 'signed-out':
      return 'Scry could not be read: signed out.' + last;
    case 'wrong-passphrase':
      return 'Scry could not be read: its passphrase has changed.';
    default:
      return `Scry could not be read: ${message ?? 'something went wrong'}.` + last;
  }
}
