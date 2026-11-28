// 05 — Moments: the notable days and messages in the selected range.
import { dayToDate } from '../../stats/analyze';
import type { Ctx } from '../dashboard';
import { dateLabel, duration, esc, fmt, timeOfDay } from '../format';
import { head } from './charts';

export function renderMoments(el: HTMLElement, ctx: Ctx): void {
  const { prep, an } = ctx;
  const mo = an.moments;
  const who = (p: number) => `<span class="who"><i class="dot" style="background:${prep.people[p].color}"></i>${esc(prep.people[p].name)}</span>`;
  const cards: string[] = [];

  if (mo.first) cards.push(`<div class="moment wide"><div class="eyebrow">Where it begins</div><div class="when">${dateLabel(mo.first.ts)} · ${timeOfDay(mo.first.ts)}</div>
    <blockquote>“${esc(mo.first.text || '…')}”</blockquote>${who(mo.first.p)}</div>`);
  if (mo.busiestDay) cards.push(`<div class="moment wide"><div class="eyebrow">The busiest day</div>
    <div class="big">${fmt(mo.busiestDay.count)}<small>messages on ${dateLabel(dayToDate(mo.busiestDay.day))}</small></div>
    <div class="samples">${mo.busiestDay.samples.map((s) => `<div style="--c:${prep.people[s.p].color}">${esc(s.text)}</div>`).join('')}</div></div>`);
  if (mo.marathon) {
    const mins = (mo.marathon.end - mo.marathon.start) / 1000;
    cards.push(`<div class="moment"><div class="eyebrow">The marathon</div><div class="big">${fmt(mo.marathon.messages)}<small>messages</small></div>
      <div class="when">${dateLabel(mo.marathon.start)} · ${timeOfDay(mo.marathon.start)}</div><div class="who">Back and forth without a 30-minute break, for ${duration(mins)}.</div></div>`);
  }
  cards.push(`<div class="moment"><div class="eyebrow">Longest streak</div><div class="big">${fmt(mo.streak.days)}<small>days in a row</small></div>
    <div class="when">${mo.streak.days ? `${dateLabel(dayToDate(mo.streak.start))} → ${dateLabel(dayToDate(mo.streak.end))}` : ''}</div></div>`);
  cards.push(`<div class="moment"><div class="eyebrow">Longest silence</div><div class="big">${fmt(mo.silence.days)}<small>quiet days</small></div>
    <div class="when">${mo.silence.days ? `${dateLabel(dayToDate(mo.silence.start))} → ${dateLabel(dayToDate(mo.silence.end))}` : 'Not a single day missed'}</div></div>`);
  if (mo.longestCall) cards.push(`<div class="moment"><div class="eyebrow">Longest call</div><div class="big">${duration(mo.longestCall.durationSec)}</div>
    <div class="when">${dateLabel(mo.longestCall.ts)} · ${timeOfDay(mo.longestCall.ts)}</div><div class="who">Started by ${esc(mo.longestCall.from)}</div></div>`);
  else cards.push(`<div class="moment"><div class="eyebrow">Days you talked</div><div class="big">${fmt(an.totals.activeDays)}<small>of ${fmt(an.totals.spanDays)}</small></div></div>`);
  if (mo.mostReacted) cards.push(`<div class="moment wide"><div class="eyebrow">Most reacted · ${fmt(mo.mostReacted.reactions)} reactions</div>
    <div class="when">${dateLabel(mo.mostReacted.ts)}</div><blockquote class="small">“${esc(mo.mostReacted.text || '…')}”</blockquote>${who(mo.mostReacted.p)}</div>`);
  if (mo.longestMessage) cards.push(`<div class="moment wide"><div class="eyebrow">Longest message · ${fmt(mo.longestMessage.words)} words</div>
    <div class="when">${dateLabel(mo.longestMessage.ts)} · ${timeOfDay(mo.longestMessage.ts)}</div>
    <blockquote class="small">“${esc(mo.longestMessage.text.length > 340 ? mo.longestMessage.text.slice(0, 339) + '…' : mo.longestMessage.text)}”</blockquote>${who(mo.longestMessage.p)}</div>`);

  el.innerHTML = head('05', 'Moments', `The days that <em>stood out</em>`) + `<div class="moments">${cards.join('')}</div>`;
}
