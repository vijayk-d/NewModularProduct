// Job Scout's daily run: at most once per calendar day (local time), at or after the chosen time. Pure.
// A day that already has a run, successful or failed, is finished: nothing is retried until the next day.
export const DEFAULT_DAILY_TIME = '07:30';

export function parseDailyTime(value) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
  return m ? {hour: Number(m[1]), minute: Number(m[2]), text: m[0]} : parseDailyTime(DEFAULT_DAILY_TIME);
}

const pad = n => String(n).padStart(2, '0');
export const localDay = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// lastRunDay: the local day (YYYY-MM-DD) of the last daily run, or ''.
export function dailyRunDue({now = new Date(), lastRunDay = '', time = DEFAULT_DAILY_TIME} = {}) {
  const t = parseDailyTime(time), today = localDay(now);
  if (lastRunDay === today) return {due: false, reason: 'already-ran-today', day: today};
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < t.hour * 60 + t.minute) return {due: false, reason: 'before-time', day: today};
  return {due: true, reason: 'due', day: today};
}
