import type { Chat } from '../types';
import { parseHtmlExport } from './html';
import { parseJsonExport } from './json';

export interface ExportFile { name: string; text: () => Promise<string> }

const baseName = (n: string) => n.replace(/\\/g, '/').split('/').pop() ?? n;
const dirName = (n: string) => n.replace(/\\/g, '/').split('/').slice(0, -1).join('/');

/**
 * Parse the files of a Telegram chat export folder (JSON or HTML) into a normalized Chat.
 * Unrelated files (css, images, js, ...) are ignored.
 */
export async function parseExport(files: ExportFile[]): Promise<Chat> {
  const json = files.find((f) => baseName(f.name).toLowerCase() === 'result.json');
  if (json) return parseJsonExport(await json.text());

  const html = files.filter((f) => /^messages\d*\.html$/i.test(baseName(f.name)));
  if (html.length) {
    // If several chat folders were dropped at once, use the one with the most pages.
    const byDir = new Map<string, ExportFile[]>();
    for (const f of html) {
      const d = dirName(f.name);
      byDir.set(d, [...(byDir.get(d) ?? []), f]);
    }
    const pages = [...byDir.values()].sort((a, b) => b.length - a.length)[0];
    const num = (f: ExportFile) => parseInt(baseName(f.name).replace(/\D/g, '') || '1', 10);
    pages.sort((a, b) => num(a) - num(b)); // messages, messages2, ... messages10 (numeric, not lexical)
    return parseHtmlExport(pages);
  }

  throw new Error(
    "Couldn't find a Telegram export in these files. Choose the whole export folder, which should contain result.json (JSON export) or messages.html (HTML export).",
  );
}
