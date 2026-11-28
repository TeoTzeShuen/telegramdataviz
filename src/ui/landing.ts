// Landing page: drop / pick a Telegram export folder. Everything is read locally.
import { forceCenter, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3';
import type { ExportFile } from '../parse';
import { PALETTE } from '../stats/prepare';
import { exportGuide } from './exportguide';

const WANTED = /^(result\.json|messages\d*\.html)$/i;

async function filesFromEntry(entry: FileSystemEntry, path = ''): Promise<ExportFile[]> {
  if (entry.isFile) {
    if (!WANTED.test(entry.name)) return [];
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    return [{ name: path + entry.name, text: () => file.text() }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    all.push(...batch);
  }
  const nested = await Promise.all(all.map((e) => filesFromEntry(e, `${path}${entry.name}/`)));
  return nested.flat();
}

export type Status = (s: string, err?: boolean) => void;

export function renderLanding(root: HTMLElement, onFiles: (files: ExportFile[], status: Status) => void): void {
  root.innerHTML = `
    <div class="landing">
      <div class="copy">
        <div class="logo">atlas</div>
        <h1>Your chats,<em>mapped as one living system.</em></h1>
        <p>Drop a Telegram chat export to see the words you share, how they cluster, who says what, and how it all shifts over the months. It runs entirely in this browser tab. Nothing is uploaded.</p>
        <div class="drop" id="drop">
          <div class="ico">✦</div>
          <div><div class="t">Drop an export folder here</div><div class="s">JSON (result.json) or HTML (messages.html…) export of one chat</div></div>
          <div class="acts">
            <button class="btn-lime" id="pick-dir">Choose folder</button>
            <button class="btn-ghost" id="pick-file">or pick files</button>
          </div>
        </div>
        <div class="samples-row" id="samples"></div>
        <div class="status" id="status"></div>
        <div class="how">
          <div><b>01 · EXPORT</b>Telegram Desktop → chat name → More → Export chat history. Untick Photos, pick JSON.</div>
          <div><b>02 · DROP</b>Drop the result.json it saves (or the whole folder). HTML exports work too.</div>
          <div><b>03 · EXPLORE</b>Drag the months, click words, compare people. Close the tab and it is gone.</div>
        </div>
        <div class="landing-foot"><i class="dot"></i>Processed locally · no network requests · nothing stored</div>
      </div>
      <div class="art"><canvas id="art"></canvas><div class="guide-host" id="guide"></div></div>
      <input type="file" id="dir-input" webkitdirectory multiple hidden />
      <input type="file" id="file-input" accept=".json,.html" multiple hidden />
    </div>`;

  const statusEl = root.querySelector<HTMLDivElement>('#status')!;
  const status: Status = (s, err = false) => {
    statusEl.textContent = s;
    statusEl.classList.toggle('err', err);
  };
  const go = (files: ExportFile[]) => {
    if (!files.length) return status('No result.json or messages.html found in what you chose.', true);
    onFiles(files, status);
  };

  const drop = root.querySelector<HTMLDivElement>('#drop')!;
  const dirInput = root.querySelector<HTMLInputElement>('#dir-input')!;
  const fileInput = root.querySelector<HTMLInputElement>('#file-input')!;
  root.querySelector('#pick-dir')!.addEventListener('click', () => dirInput.click());
  root.querySelector('#pick-file')!.addEventListener('click', () => fileInput.click());
  const fromInput = (inp: HTMLInputElement) => go([...(inp.files ?? [])]
    .filter((f) => WANTED.test(f.name))
    .map((f) => ({ name: f.webkitRelativePath || f.name, text: () => f.text() })));
  dirInput.addEventListener('change', () => fromInput(dirInput));
  fileInput.addEventListener('change', () => fromInput(fileInput));

  const landing = root.querySelector<HTMLDivElement>('.landing')!;
  landing.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  landing.addEventListener('dragleave', (e) => { if (!landing.contains(e.relatedTarget as Node)) drop.classList.remove('over'); });
  landing.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const entries = [...(e.dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry()).filter((x): x is FileSystemEntry => !!x);
    status('Reading files…');
    go((await Promise.all(entries.map((en) => filesFromEntry(en)))).flat());
  });

  if (import.meta.env.DEV) devSamples(root.querySelector('#samples')!, go);
  art(root.querySelector<HTMLCanvasElement>('#art')!);
  exportGuide(root.querySelector<HTMLElement>('#guide')!);
}

/** Dev server only: buttons for local sampleset* folders (see vite.config.ts). */
async function devSamples(el: HTMLElement, go: (f: ExportFile[]) => void): Promise<void> {
  try {
    const list: { name: string; files: string[] }[] = await (await fetch('/__samples')).json();
    if (!list.length) return;
    el.innerHTML = `<span class="eyebrow">dev samples</span>` + list.map((s) => `<button class="chip" data-s="${s.name}">${s.name}</button>`).join('');
    el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => {
      const s = list.find((x) => x.name === b.dataset.s)!;
      go(s.files.map((f) => ({ name: `${s.name}/${f}`, text: async () => (await fetch(`/${s.name}/${f}`)).text() })));
    }));
  } catch { /* not available */ }
}

/** Decorative drifting constellation. */
function art(canvas: HTMLCanvasElement): void {
  type N = SimulationNodeDatum & { r: number; c: string };
  const nodes: N[] = Array.from({ length: 110 }, (_, i) => ({ r: i < 6 ? 7 - i * 0.6 : 1.2 + Math.random() * 2.4, c: PALETTE[i % 5] }));
  const links = nodes.slice(1).map((_, i) => ({ source: i + 1, target: Math.floor(Math.pow(Math.random(), 2.2) * Math.min(i + 1, 14)) }));
  const ctx = canvas.getContext('2d')!;
  let w = 0, h = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    w = r.width; h = r.height;
    canvas.width = w * devicePixelRatio; canvas.height = h * devicePixelRatio;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  };
  resize();
  new ResizeObserver(resize).observe(canvas);
  const sim = forceSimulation(nodes)
    .force('link', forceLink(links).distance(46).strength(0.6))
    .force('charge', forceManyBody().strength(-55))
    .force('center', forceCenter(0, 0))
    .alphaDecay(0)
    .velocityDecay(0.6);
  let t = 0;
  sim.on('tick', () => {
    if (!canvas.isConnected) return void sim.stop();
    t += 0.004;
    for (const n of nodes) { n.vx! += (Math.random() - 0.5) * 0.08; n.vy! += (Math.random() - 0.5) * 0.08; }
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(Math.sin(t) * 0.05);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = 'rgba(160,150,255,0.18)';
    for (const l of links as unknown as { source: N; target: N }[]) {
      ctx.beginPath(); ctx.moveTo(l.source.x!, l.source.y!); ctx.lineTo(l.target.x!, l.target.y!); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const n of nodes) {
      const g = ctx.createRadialGradient(n.x!, n.y!, 0, n.x!, n.y!, n.r * 5);
      g.addColorStop(0, n.c + '88'); g.addColorStop(1, n.c + '00');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x!, n.y!, n.r * 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = n.r > 4 ? '#fff' : n.c; ctx.beginPath(); ctx.arc(n.x!, n.y!, n.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  });
}
