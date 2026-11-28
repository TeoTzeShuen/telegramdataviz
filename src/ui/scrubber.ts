// Month range scrubber with two handles and a draggable selection.
import { monthLabel, monthShort } from './format';

export class Scrubber {
  private range: [number, number];
  private ro: ResizeObserver | null = null;
  private tickW = -1;
  private sel: HTMLDivElement;
  private hA: HTMLDivElement;
  private hB: HTMLDivElement;
  private track: HTMLDivElement;
  private ticks: HTMLDivElement;

  constructor(
    el: HTMLElement,
    private m0: number,
    private m1: number,
    /** live while dragging */
    private onInput: (r: [number, number]) => void,
    /** on release */
    private onChange: (r: [number, number]) => void,
  ) {
    this.range = [m0, m1];
    el.innerHTML = `
      <div class="track"><div class="rail"></div><div class="sel"></div><div class="handle a"></div><div class="handle b"></div></div>
      <div class="ticks"></div>`;
    this.track = el.querySelector('.track')!;
    this.sel = el.querySelector('.sel')!;
    this.hA = el.querySelector('.handle.a')!;
    this.hB = el.querySelector('.handle.b')!;
    this.ticks = el.querySelector('.ticks')!;
    if (m1 === m0) {
      el.style.display = 'none';
      return;
    }
    this.drag(this.hA, (m) => [Math.min(m, this.range[1]), this.range[1]]);
    this.drag(this.hB, (m) => [this.range[0], Math.max(m, this.range[0])]);
    let grabOffset = 0;
    this.drag(this.sel, (m) => {
      const w = this.range[1] - this.range[0];
      const a = Math.max(this.m0, Math.min(this.m1 - w, m - grabOffset));
      return [a, a + w];
    }, (m) => (grabOffset = m - this.range[0]));
    // tick density depends on the bar's width, so re-render labels when it changes
    this.ro = new ResizeObserver(() => this.renderTicks());
    this.ro.observe(this.track);
    this.renderTicks();
    this.update();
  }

  set(r: [number, number]): void {
    this.range = r;
    this.update();
  }

  destroy(): void {
    this.ro?.disconnect();
    this.ro = null;
  }

  private pos(m: number) {
    return ((m - this.m0) / (this.m1 - this.m0)) * 100;
  }

  private monthAt(clientX: number): number {
    const r = this.track.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    return Math.round(this.m0 + t * (this.m1 - this.m0));
  }

  private drag(el: HTMLElement, next: (m: number) => [number, number], start?: (m: number) => void): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      start?.(this.monthAt(e.clientX));
      const move = (ev: PointerEvent) => {
        const r = next(this.monthAt(ev.clientX));
        if (r[0] !== this.range[0] || r[1] !== this.range[1]) {
          this.range = r;
          this.update();
          this.onInput(r);
        }
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        this.onChange(this.range);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
  }

  private renderTicks(): void {
    const width = this.track.clientWidth;
    if (!width || width === this.tickW) return;
    this.tickW = width;
    const n = this.m1 - this.m0;
    // Smallest calendar-aligned step whose labels fit; years only once the step reaches 12 months.
    const steps = [1, 2, 3, 6, 12, 24, 60];
    const fits = (every: number) => (n / every) * (every >= 12 ? 44 : 64) <= width;
    const every = steps.find(fits) ?? steps[steps.length - 1];
    let html = '';
    for (let m = this.m0; m <= this.m1; m++) {
      if (m % every !== 0) continue; // aligned to Jan, so Jan is always a tick and never collides with a neighbour
      const year = Math.floor(m / 12);
      const label = every >= 12 ? String(year) : m % 12 === 0 ? `${monthShort(m)} ’${String(year).slice(2)}` : monthShort(m);
      html += `<span class="tick" data-m="${m}" style="left:${this.pos(m)}%">${label}</span>`;
    }
    this.ticks.innerHTML = html;
    this.update();
  }

  private update(): void {
    const [a, b] = this.range;
    this.hA.style.left = `${this.pos(a)}%`;
    this.hB.style.left = `${this.pos(b)}%`;
    this.sel.style.left = `${this.pos(a)}%`;
    this.sel.style.width = `${Math.max(0.6, this.pos(b) - this.pos(a))}%`;
    this.hA.title = monthLabel(a);
    this.hB.title = monthLabel(b);
    this.ticks.querySelectorAll<HTMLSpanElement>('.tick').forEach((t) => {
      const m = +t.dataset.m!;
      t.classList.toggle('in', m >= a && m <= b);
    });
  }
}
