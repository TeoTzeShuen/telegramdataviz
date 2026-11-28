import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import { parseExport, type ExportFile } from './parse';
import type { LoadRequest, LoadResponse } from './stats/load.worker';
import { prepare, type Prepared } from './stats/prepare';
import { renderDashboard, type InitialDashboard } from './ui/dashboard';
import { renderLanding, type Status } from './ui/landing';

const root = document.getElementById('app')!;
document.getElementById('portrait-warn-dismiss')?.addEventListener('click', () => {
  document.getElementById('portrait-warn')?.classList.add('dismissed');
});
let dispose: (() => void) | null = null;
const baseName = (n: string) => n.replace(/\\/g, '/').split('/').pop() ?? n;
const paintYield = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function runWorker(req: LoadRequest, status: Status): Promise<{ prep: Prepared; initial: InitialDashboard }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./stats/load.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<LoadResponse>) => {
      const m = e.data;
      if (m.type === 'status') status(m.text);
      else if (m.type === 'done') {
        w.terminate();
        resolve({ prep: m.prep, initial: { an: m.an, graph: m.graph, clusters: m.clusters } });
      } else {
        w.terminate();
        reject(new Error(m.message));
      }
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message || 'Worker failed'));
    };
    w.postMessage(req);
  });
}

async function loadChat(files: ExportFile[], status: Status): Promise<{ prep: Prepared; initial?: InitialDashboard }> {
  status(`Reading ${files.length} file${files.length > 1 ? 's' : ''}…`);
  await paintYield(); // ensure "Reading…" paints before heavy work
  const json = files.find((f) => baseName(f.name).toLowerCase() === 'result.json');
  if (typeof Worker !== 'undefined') {
    if (json) return runWorker({ kind: 'json', raw: await json.text(), maxNodes: 220 }, status);
    const chat = await parseExport(files); // HTML needs DOMParser on the main thread
    status(`Analysing ${chat.messages.length.toLocaleString()} messages…`);
    await paintYield();
    return runWorker({ kind: 'chat', chat, maxNodes: 220 }, status);
  }
  const chat = await parseExport(files);
  status(`Analysing ${chat.messages.length.toLocaleString()} messages…`);
  await paintYield();
  return { prep: prepare(chat) };
}

function landing(): void {
  dispose?.();
  dispose = null;
  document.title = 'Chat Atlas';
  dispose = renderLanding(root, async (files, status) => {
    try {
      const { prep, initial } = await loadChat(files, status);
      document.title = `${prep.name} · Chat Atlas`;
      scrollTo(0, 0);
      dispose?.();
      dispose = renderDashboard(root, prep, landing, initial);
    } catch (err) {
      console.error(err);
      status(err instanceof Error ? err.message : String(err), true);
    }
  });
}

landing();
