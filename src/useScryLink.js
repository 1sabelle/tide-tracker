import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SYNC_URL, createSyncApi } from './sync/api.js';
import { SCRY_APP, forgetScryLink, linkScry, loadScryLink, refreshScry, saveScryCopy, saveScryLink } from './scryLink.js';
import { describeFailure } from './useSync.js';

// Keeps this device's copy of Scry's chosen activity fresh: on open, when the tab is shown again and when the
// connection comes back. A failed refresh keeps the last copy and only changes the status.
//
// status.state: unavailable (no sync server, e.g. in development), loading, off, refreshing, linked, offline,
// signed-out, wrong-passphrase, error. copy is { activities, times, fetchedAt } or null.
export function useScryLink() {
  const api = useMemo(() => (SYNC_URL ? createSyncApi({ app: SCRY_APP }) : null), []);
  const [status, setStatus] = useState(api ? { state: 'loading' } : { state: 'unavailable' });
  const [copy, setCopy] = useState(null);
  const [activityId, setActivityId] = useState(null);
  const link = useRef(null);

  const refresh = useCallback(async () => {
    const current = link.current;
    if (!current) return;
    setStatus((previous) => ({ state: 'refreshing', syncedAt: previous.syncedAt }));
    try {
      const fresh = await refreshScry(current, await api.get());
      if (link.current !== current) return;
      setCopy(fresh);
      setStatus({ state: 'linked', syncedAt: fresh.fetchedAt });
      await saveScryCopy(fresh);
    } catch (error) {
      if (link.current === current) setStatus((previous) => describeFailure(error, previous.syncedAt));
    }
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    loadScryLink()
      .then((stored) => {
        if (cancelled) return;
        if (!stored) return setStatus({ state: 'off' });
        link.current = stored.link;
        setActivityId(stored.link.activityId);
        setCopy(stored.copy);
        setStatus({ state: 'linked', syncedAt: stored.copy?.fetchedAt });
        refresh();
      })
      .catch(() => !cancelled && setStatus({ state: 'off' }));
    const onVisibility = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, refresh]);

  // Throws WrongPassphraseError, NothingInScryError, SignedOutError or OfflineError for the form to show.
  async function turnOn(passphrase) {
    const result = await linkScry(passphrase, await api.get());
    await saveScryLink(result.link, result.copy);
    link.current = result.link;
    setActivityId(result.link.activityId);
    setCopy(result.copy);
    setStatus({ state: 'linked', syncedAt: result.copy.fetchedAt });
  }

  // Counts another Scry activity as unprotected sex, or none (null).
  async function chooseActivity(id) {
    if (!link.current) return;
    link.current = { ...link.current, activityId: id };
    // The old activity's times are dropped at once, so they never show as the new one's while offline.
    const cleared = copy && { ...copy, times: {} };
    setActivityId(id);
    setCopy(cleared);
    await saveScryLink(link.current, cleared);
    await refresh();
  }

  async function turnOff() {
    link.current = null;
    setCopy(null);
    setActivityId(null);
    setStatus({ state: 'off' });
    await forgetScryLink();
  }

  const isOn = !['off', 'loading', 'unavailable'].includes(status.state);
  return { status, isOn, copy, activityId, refresh, turnOn, chooseActivity, turnOff };
}
