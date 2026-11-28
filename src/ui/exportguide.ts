// Landing page: an animated walkthrough of exporting a chat from Telegram Desktop.
// A small mock window plays the four steps with a moving cursor, then loops.

const ico = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  back: ico('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  search: ico('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
  dots: ico('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
  bell: ico('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  sliders: ico('<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>'),
  leave: ico('<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>'),
  more: ico('<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>'),
  photo: ico('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 16l5-5 4 4 2-2 5 5"/>'),
  video: ico('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>'),
  file: ico('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>'),
  link: ico('<path d="M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1"/><path d="M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1"/>'),
  mic: ico('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  timer: ico('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'),
  addUser: ico('<circle cx="10" cy="8" r="4"/><path d="M3 20a7 7 0 0 1 14 0M19 8v6M16 11h6"/>'),
  export: ico('<path d="M4 6h10M4 12h7M4 18h10M18 5v14M15 16l3 3 3-3"/>'),
  folder: ico('<path d="M3 6h6l2 2h10v11H3z"/>'),
  flag: ico('<path d="M5 21V4h12l-2 4 2 4H5"/>'),
  check: ico('<path d="M5 12l5 5 9-10"/>'),
};

const STEPS = [
  'Open the chat and click its <b>name</b> at the top.',
  'Click <b>More</b>.',
  'Choose <b>Export chat history</b>.',
  'Untick <b>Photos</b>, set Format to <b>JSON</b>, then <b>Export</b>. Any size limit is fine.',
  'Drop the <b>result.json</b> it saves onto this page.',
];

export function exportGuide(host: HTMLElement): () => void {
  host.innerHTML = `
    <div class="guide">
      <div class="guide-head"><span class="eyebrow">How to export</span><h3>Four clicks in <em>Telegram Desktop</em></h3></div>
      <div class="tg" id="tg">
        <div class="tg-bar"><span class="tg-app"><i></i>Telegram</span><span class="tg-ctl"><i>—</i><i>▢</i><i>✕</i></span></div>
        <div class="tg-body">
          <section class="tg-screen tg-chat">
            <header class="tg-head" data-t="header">${I.back}<span class="av av-g"></span><div><b>Weekend plans</b><small>6 members</small></div>${I.search}${I.dots}</header>
            <div class="tg-pin"><b>Pinned message</b>Cabin booked, pay Ari by Friday</div>
            <div class="tg-msgs">
              <div class="msg out">who's bringing the speaker<time>21:02</time></div>
              <div class="msg in"><span class="av av-1"></span><p><b style="color:#ff8a65">Sam</b>me, and snacks<time>21:03</time></p></div>
              <div class="msg in"><span class="av av-2"></span><p><b style="color:#62d9e8">Noor</b>pls not the durian chips again<time>21:03</time></p></div>
              <div class="msg out">they were GOOD<time>21:04</time></div>
              <div class="msg in"><span class="av av-1"></span><p><b style="color:#ff8a65">Sam</b>leaving at 8 sharp, no excuses<time>21:06</time></p></div>
            </div>
            <div class="tg-input">Write a message…</div>
          </section>
          <section class="tg-screen tg-info">
            <div class="tg-info-top">${I.back}<span class="av av-g big"></span><b>Weekend plans</b><small>6 members</small></div>
            <div class="tg-acts">
              <span>${I.bell}Mute</span><span>${I.sliders}Manage</span><span>${I.leave}Leave</span><span data-t="more">${I.more}More</span>
            </div>
            <ul class="tg-list">
              <li>${I.photo}212 photos</li><li>${I.video}9 videos</li><li>${I.file}31 files</li>
              <li>${I.link}84 shared links</li><li>${I.mic}46 voice messages</li>
            </ul>
            <div class="tg-members">6 MEMBERS</div>
            <div class="tg-menu">
              <span>${I.timer}Auto-Delete</span><hr/>
              <span>${I.addUser}Add members</span><span>${I.sliders}Manage group</span>
              <span data-t="export">${I.export}Export chat history</span>
              <span>${I.folder}Add to folder</span><span>${I.flag}Report</span><span class="red">${I.leave}Leave group</span>
            </div>
          </section>
          <div class="tg-modal">
            <div class="tg-dialog">
              <h4>Chat export settings <i>✕</i></h4>
              <label data-t="photos"><i class="cb on">${I.check}</i>Photos</label>
              <label><i class="cb">${I.check}</i>Videos</label>
              <label><i class="cb">${I.check}</i>Voice messages</label>
              <label><i class="cb">${I.check}</i>Video messages</label>
              <label><i class="cb">${I.check}</i>Stickers</label>
              <label><i class="cb">${I.check}</i>GIFs</label>
              <label><i class="cb">${I.check}</i>Files<small>Size limit: 4000 MB</small></label>
              <div class="tg-slider"><i></i></div>
              <div class="tg-fmt">Format: <span class="sel" data-t="format"><span id="tg-fmt">HTML</span> ⌃</span>, Path: Downloads\\Telegram…</div>
              <div class="tg-from">From: the oldest message, to: present</div>
              <div class="tg-btns"><span>Cancel</span><span class="pri" data-t="go">Export</span></div>
              <div class="tg-fmt-menu">
                <span data-f="HTML" class="cur">Human-readable HTML</span><span data-f="JSON" data-t="json">Machine-readable JSON</span><span data-f="Both">Both</span>
              </div>
            </div>
          </div>
          <div class="tg-done">
            <div class="tg-prog"><i></i></div>
            <div class="tg-saved">Saved to <b>Downloads › Telegram Desktop › ChatExport_…</b></div>
            <div class="tg-chip">{ }<span>result.json</span></div>
          </div>
        </div>
        <div class="tg-cursor"><svg viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10 19z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></svg></div>
      </div>
      <ol class="guide-steps">${STEPS.map((s, i) => `<li data-s="${i}"><b>${i < 4 ? `0${i + 1}` : '→'}</b><span>${s}</span></li>`).join('')}</ol>
    </div>`;
  return play(host.querySelector<HTMLElement>('.guide')!);
}

class Stopped extends Error {}

function play(root: HTMLElement): () => void {
  const tg = root.querySelector<HTMLElement>('.tg')!;
  const cursor = tg.querySelector<HTMLElement>('.tg-cursor')!;
  const $ = (sel: string) => tg.querySelector<HTMLElement>(sel)!;
  const t = (name: string) => $(`[data-t="${name}"]`);
  const fast = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let stopped = false;
  let timer = 0;
  let remaining = 0;
  let deadline = 0;
  let curRes: (() => void) | null = null;
  let curRej: ((e: unknown) => void) | null = null;
  const ripTimers = new Set<number>();

  const fire = () => {
    timer = 0;
    const res = curRes, rej = curRej;
    curRes = curRej = null;
    if (stopped || !root.isConnected) rej?.(new Stopped());
    else res?.();
  };
  const onVis = () => {
    if (!curRes) return;
    if (document.hidden) {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
        remaining = Math.max(0, deadline - performance.now());
      }
    } else if (!timer) {
      deadline = performance.now() + remaining;
      timer = window.setTimeout(fire, remaining);
    }
  };
  document.addEventListener('visibilitychange', onVis);

  const wait = (ms: number) => new Promise<void>((res, rej) => {
    if (stopped || !root.isConnected) return rej(new Stopped());
    curRes = res;
    curRej = rej;
    remaining = ms;
    if (!document.hidden) {
      deadline = performance.now() + ms;
      timer = window.setTimeout(fire, ms);
    }
  });
  const step = (i: number) => root.querySelectorAll<HTMLElement>('.guide-steps li').forEach((li) => li.classList.toggle('on', +li.dataset.s! === i));

  // Cursor coordinates are in the window's own (unscaled) pixels.
  const moveTo = async (el: HTMLElement, dx = 0.5, dy = 0.5) => {
    const box = tg.getBoundingClientRect(), r = el.getBoundingClientRect(), s = box.width / tg.offsetWidth;
    cursor.style.transform = `translate(${(r.left - box.left + r.width * dx) / s}px, ${(r.top - box.top + r.height * dy) / s}px)`;
    await wait(fast ? 150 : 900);
  };
  const click = async (el: HTMLElement) => {
    el.classList.add('hl');
    await wait(fast ? 100 : 450);
    cursor.classList.add('down');
    const rip = document.createElement('i');
    rip.className = 'tg-ripple';
    cursor.append(rip);
    await wait(160);
    cursor.classList.remove('down');
    el.classList.remove('hl');
    const rt = window.setTimeout(() => { ripTimers.delete(rt); rip.remove(); }, 600);
    ripTimers.add(rt);
  };
  const show = (sel: string, on = true) => $(sel).classList.toggle('on', on);

  void (async () => {
    try {
      for (;;) {
        // reset to the chat view behind a fade, so the screens don't cross-fade over each other
        const body = $('.tg-body');
        body.classList.add('out');
        await wait(400);
        body.classList.add('instant');
        for (const s of ['.tg-info', '.tg-menu', '.tg-modal', '.tg-fmt-menu', '.tg-done']) show(s, false);
        show('.tg-chat');
        t('photos').querySelector('.cb')!.classList.add('on');
        $('#tg-fmt').textContent = 'HTML';
        tg.querySelectorAll('[data-f]').forEach((f) => f.classList.toggle('cur', (f as HTMLElement).dataset.f === 'HTML'));
        cursor.style.transform = 'translate(300px, 470px)';
        void body.offsetWidth; // apply the reset before turning transitions back on
        body.classList.remove('instant', 'out');
        step(0);
        await wait(1200);

        await moveTo(t('header'), 0.45);
        await click(t('header'));
        show('.tg-info'); show('.tg-chat', false);
        step(1);
        await wait(700);

        await moveTo(t('more'));
        await click(t('more'));
        show('.tg-menu');
        step(2);
        await wait(600);

        await moveTo(t('export'), 0.4);
        await click(t('export'));
        show('.tg-menu', false); show('.tg-modal');
        step(3);
        await wait(900);

        await moveTo(t('photos').querySelector<HTMLElement>('.cb')!);
        await click(t('photos'));
        t('photos').querySelector('.cb')!.classList.remove('on');
        await wait(500);
        await moveTo(t('format'));
        await click(t('format'));
        show('.tg-fmt-menu');
        await wait(500);
        await moveTo(t('json'), 0.4);
        await click(t('json'));
        $('#tg-fmt').textContent = 'JSON';
        tg.querySelectorAll('[data-f]').forEach((f) => f.classList.toggle('cur', (f as HTMLElement).dataset.f === 'JSON'));
        await wait(350);
        show('.tg-fmt-menu', false);
        await wait(500);
        await moveTo(t('go'));
        await click(t('go'));
        show('.tg-modal', false); show('.tg-done');
        step(4);
        cursor.style.transform = 'translate(330px, 520px)';
        await wait(4200);
      }
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
    }
  })();

  return () => {
    stopped = true;
    clearTimeout(timer);
    timer = 0;
    for (const rt of ripTimers) clearTimeout(rt);
    ripTimers.clear();
    document.removeEventListener('visibilitychange', onVis);
    const rej = curRej;
    curRes = curRej = null;
    rej?.(new Stopped());
  };
}
