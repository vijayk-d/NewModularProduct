// The local daily trigger for Job Scout: while JobApp runs, it checks every 15 minutes whether today's run is due.
// It is started only when the "Job Scout daily run" toggle is on (off by default). It never retries a failed day:
// the use case records the day's run and dailyRunDue says "already ran today" until the next calendar day.
export const DAILY_CHECK_MS = 15 * 60 * 1000;

export function createJobScoutDailyTrigger({scout, intervalMs = DAILY_CHECK_MS, firstCheckMs = 60 * 1000, timers = globalThis, log = () => {}}) {
  let interval = null, first = null, busy = false;
  async function check() {
    if (busy) return null;
    busy = true;
    try {
      const result = await scout.dailyTick();
      if (result?.ran) log(`[JOB_SCOUT] daily run ${result.status || 'done'}${result.summary ? ': ' + result.summary.added + ' new advert(s)' : ''}`);
      return result;
    } catch { log('[JOB_SCOUT] daily check failed; not retried until the next check'); return null; }
    finally { busy = false; }
  }
  return {
    check,
    start() {
      if (interval) return;
      first = timers.setTimeout(check, firstCheckMs); first?.unref?.();
      interval = timers.setInterval(check, intervalMs); interval?.unref?.();
    },
    stop() { if (first) timers.clearTimeout(first); if (interval) timers.clearInterval(interval); first = interval = null; },
    get started() { return Boolean(interval); }
  };
}
