const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export function compact(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
  return fmt(n);
}
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const monthLabel = (k: number, year = true) => `${MONTHS[k % 12]}${year ? ' ' + Math.floor(k / 12) : ''}`;
export const monthShort = (k: number) => MONTHS[k % 12];
export const monthDate = (k: number) => new Date(Math.floor(k / 12), k % 12, 1);
export function dateLabel(d: Date | number, withYear = true): string {
  const x = typeof d === 'number' ? new Date(d) : d;
  return `${x.getDate()} ${MONTHS[x.getMonth()]}${withYear ? ' ' + x.getFullYear() : ''}`;
}
export function hourLabel(h: number): string {
  if (h === 0) return '12am';
  if (h === 12) return '12pm';
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}
export function duration(sec: number | null): string {
  if (sec === null) return '—';
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}
export const timeOfDay = (ts: number) => {
  const d = new Date(ts);
  return `${hourLabel(d.getHours()).replace(/(am|pm)/, '')}:${String(d.getMinutes()).padStart(2, '0')}${d.getHours() < 12 ? 'am' : 'pm'}`;
};
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
