import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import { parseExport } from './parse';
import { prepare } from './stats/prepare';
import { renderDashboard } from './ui/dashboard';
import { renderLanding } from './ui/landing';

const root = document.getElementById('app')!;

function landing(): void {
  document.title = 'Chat Atlas';
  renderLanding(root, async (files, status) => {
    try {
      status(`Reading ${files.length} file${files.length > 1 ? 's' : ''}…`);
      const chat = await parseExport(files);
      status(`Analysing ${chat.messages.length.toLocaleString()} messages…`);
      await new Promise((r) => setTimeout(r, 30)); // let the status paint
      const prep = prepare(chat);
      document.title = `${prep.name} · Chat Atlas`;
      scrollTo(0, 0);
      renderDashboard(root, prep, landing);
    } catch (err) {
      console.error(err);
      status(err instanceof Error ? err.message : String(err), true);
    }
  });
}

landing();
