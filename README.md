# Chat Atlas

A desktop dashboard for a single Telegram chat export. Drop in the export and see the words you share as a glowing network that shifts month by month, plus when you talk, who carries the conversation, what you actually say, and the standout moments.

Everything runs in the browser tab. Nothing is uploaded and nothing is stored.

## Exporting a chat

In Telegram Desktop: open the chat, click its name, then **More → Export chat history**. Untick **Photos**, set **Format** to **JSON**, and export. Drop the `result.json` (or the whole export folder) onto the page. HTML exports work too.

## Running it

```sh
npm install
npm run sample   # generate two fake demo chats (sampleset-demo-*)
npm run dev      # the demo chats appear as buttons on the landing page
```

Other scripts:

- `npm run check`: runs every `sampleset*` folder through the pipeline and prints stats and clusters.
- `npm run typecheck`, `npm run build`.

## How the word map works

Words are linked when the same person says them within one burst of messages (gaps under three minutes). Links are scored by normalised pointwise mutual information, each word keeps its strongest four, and clusters come from Louvain community detection on the whole chat, so they stay put while you scrub through the months.

## Privacy

Real chat exports never belong in this repo. `.gitignore` blocks `sampleset*/`, `result.json` and `messages*.html`. The demo chats are invented by `scripts/make-sample.ts`.

Built with Vite, TypeScript, D3, force-graph and graphology.
