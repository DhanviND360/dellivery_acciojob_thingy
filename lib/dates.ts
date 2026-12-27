import type { Lang, Slot } from './types';
const DAY = 86400000;
let fixedNow: number | null = null;
/** Tests pin the clock; production always uses the real one. */
export const setNow = (ms: number | null) => { fixedNow = ms; };
export const now = () => fixedNow ?? Date.now();
export const iso = () => new Date(now()).toISOString();

const ist = () => new Date(now() + 5.5 * 3600000);
export const istToday = () => ist().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
export const offsetOf = (d: string) => Math.round((Date.parse(d) - Date.parse(istToday())) / DAY);

/** Last IST hour at which a same-day slot can still be promised. */
const CUTOFF: Record<Slot, number> = { morning: 10, afternoon: 14, evening: 18 };
export const slotGone = (d: string, s: Slot) => d === istToday() && ist().getUTCHours() >= CUTOFF[s];
export const SLOTS: Slot[] = ['morning', 'afternoon', 'evening'];

export type DateCheck = 'ok' | 'sunday' | 'too_far' | 'past' | 'slot_gone';
export function checkDate(d: string, s?: Slot): DateCheck {
  const o = offsetOf(d);
  if (o < 0) return 'past';
  if (o > 3) return 'too_far';
  if (weekday(d) === 0) return 'sunday';
  if (s ? slotGone(d, s) : SLOTS.every((x) => slotGone(d, x))) return 'slot_gone';
  return 'ok';
}
/** First deliverable date on or after `from`, or before it if the window has closed. */
export function nextValid(from: string, s?: Slot): string {
  for (let i = Math.max(0, offsetOf(from)); i <= 3; i++) {
    const d = addDays(istToday(), i);
    if (checkDate(d, s) === 'ok') return d;
  }
  for (let i = 3; i >= 0; i--) {
    const d = addDays(istToday(), i);
    if (checkDate(d, s) === 'ok') return d;
  }
  return addDays(istToday(), 1);
}
const LOCALE: Record<Lang, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
const REL: Record<Lang, string[]> = {
  en: ['today', 'tomorrow', 'day after tomorrow'], hinglish: ['aaj', 'kal', 'parso'],
  hi: ['आज', 'कल', 'परसों'], ta: ['இன்று', 'நாளை', 'நாளை மறுநாள்'],
};
export function dayLabel(d: string, l: Lang) {
  const abs = new Intl.DateTimeFormat(LOCALE[l], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
  const rel = REL[l][offsetOf(d)];
  return rel ? `${rel} (${abs})` : abs;
}
