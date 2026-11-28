// Month range scrubber with two handles, a draggable selection and a play button that slides the window.
import { monthLabel, monthShort } from './format';

export class Scrubber {
  private range: [number, number];
  private timer = 0;
  private sel: HTMLDivElement;
  private hA: HTMLDivElement;
  private hB: HTMLDivElement;
  private track: HTMLDivElement;
  private ticks: HTMLDivElement;
  private play: HTMLButtonElement;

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
      <div class="row">
        <button class="play" title="Play through time">▶</button>
        <div class="grow">
          <div class="track"><div class="rail"></div><div class="sel"></div><div class="handle a"></div><div class="handle b"></div></div>
          <div class="ticks"></div>
        </div>
      </div>`;
    this.track = el.querySelector('.track')!;
    this.sel = el.querySelector('.sel')!;
    this.hA = el.querySelector('.handle.a')!;
    this.hB = el.querySelector('.handle.b')!;
    this.ticks = el.querySelector('.ticks')!;
    this.play = el.querySelector('.play')!;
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
    this.play.addEventListener('click', () => this.toggle());
    this.renderTicks();
    this.update();
  }

  set(r: [number, number]): void {
    this.range = r;
    this.update();
  }

  destroy(): void {
    clearInterval(this.timer);
    this.timer = 0;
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
      this.stop();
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

  private toggle(): void {
    if (this.timer) return this.stop();
    let w = this.range[1] - this.range[0];
    if (w >= this.m1 - this.m0) w = Math.max(0, Math.min(2, this.m1 - this.m0 - 1)); // full range: play a 3-month window
    let a = this.range[1] >= this.m1 ? this.m0 : this.range[0];
    this.play.textContent = '❚❚';
    const step = () => {
      this.range = [a, a + w];
      this.update();
      this.onInput(this.range); // graph only while playing; the rest of the page updates on stop
      if (a + w >= this.m1) return this.stop();
      a++;
    };
    step();
    this.timer = window.setInterval(step, 1600);
  }

  private stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = 0;
    this.play.textContent = '▶';
    this.onChange(this.range);
  }

  private renderTicks(): void {
    const n = this.m1 - this.m0 + 1;
    const every = n <= 13 ? 1 : n <= 26 ? 3 : n <= 60 ? 6 : 12;
    let html = '';
    for (let m = this.m0; m <= this.m1; m++) {
      const isJan = m % 12 === 0;
      if ((m - this.m0) % every !== 0 && !(isJan && every < 12)) continue;
      const label = isJan || m === this.m0 ? `${monthShort(m)} ’${String(Math.floor(m / 12)).slice(2)}` : monthShort(m);
      html += `<span class="tick" data-m="${m}" style="left:${this.pos(m)}%">${label}</span>`;
    }
    this.ticks.innerHTML = html;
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
