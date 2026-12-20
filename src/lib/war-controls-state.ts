export type WarControlsOutcome = 'unknown' | 'victory' | 'defeat';
export const MAX_WAR_CONTROLS_DAYS = 31;

// Client source context is useful for navigation, but is not trusted server provenance.
export interface WarControlsSource {
  version: 1;
  from: number;
  to: number;
  warId: string | null;
  warResult: WarControlsOutcome;
}

export function warControlsUrl(base: string, path: string): string {
  const normalizedBase = base.split('/').filter(Boolean).join('/');
  return `/${normalizedBase ? `${normalizedBase}/` : ''}${path.replace(/^\/+/, '')}`;
}

export function parseWarControlsUTC(date: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) return null;
  const normalizedTime = time.length === 5 ? `${time}:00` : time;
  const iso = `${date}T${normalizedTime}Z`;
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== iso.slice(0, 19)) return null;
  return parsed.getTime() / 1000;
}

export function validateWarControlsRange(from: number | null, to: number | null, maxDays: number): string | null {
  if (from === null || to === null || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from <= 0 || to <= 0)
    return 'Enter valid start and end dates and times in TCT.';
  if (!Number.isFinite(new Date(from * 1000).getTime()) || !Number.isFinite(new Date(to * 1000).getTime()))
    return 'Enter valid start and end dates and times in TCT.';
  if (from >= to) return 'End must be after start (TCT).';
  if (to - from > maxDays * 86400) return `Choose a range of at most ${maxDays} days (TCT).`;
  return null;
}

export function formatWarControlsUTC(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return Number.isFinite(date.getTime())
    ? `${date.toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} TCT`
    : 'Invalid time (TCT)';
}

export function warControlsPreset(days: number, now = new Date()) {
  const endDate = now.toISOString().slice(0, 10);
  const start = new Date(`${endDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { startDate: start.toISOString().slice(0, 10), startTime: '00:00:00', endDate, endTime: '23:59:59' };
}

export function readWarControlsSource(data: unknown): WarControlsSource | null {
  if (!data || typeof data !== 'object') return null;
  const source = (data as { warControlsSource?: Partial<WarControlsSource> }).warControlsSource;
  if (!source || source.version !== 1 || typeof source.from !== 'number' || typeof source.to !== 'number'
    || validateWarControlsRange(source.from, source.to, Infinity)
    || (source.warId !== null && (typeof source.warId !== 'string' || !/^[1-9]\d*$/.test(source.warId)))
    || !['unknown', 'victory', 'defeat'].includes(source.warResult || '')) return null;
  return source as WarControlsSource;
}
