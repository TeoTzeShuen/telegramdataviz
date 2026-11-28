// Off-thread load pipeline: JSON parse (when given raw JSON), prepare, initial analyze and initial word graph.
// HTML exports still parse via DOMParser on the main thread, then hand off Chat here for prepare/analyze/graph.
import { parseJsonExport } from '../parse/json';
import type { Chat } from '../types';
import { analyze, type Analysis } from './analyze';
import { prepare, type Prepared } from './prepare';
import { buildInitialWordGraph, type WordGraph } from './wordgraph';

export type LoadRequest =
  | { kind: 'json'; raw: string; maxNodes: number }
  | { kind: 'chat'; chat: Chat; maxNodes: number };

export type LoadResponse =
  | { type: 'status'; text: string }
  | { type: 'done'; prep: Prepared; an: Analysis; graph: WordGraph; clusters: Map<string, number> }
  | { type: 'error'; message: string };

self.onmessage = (e: MessageEvent<LoadRequest>) => {
  try {
    const req = e.data;
    const chat = req.kind === 'json' ? parseJsonExport(req.raw) : req.chat;
    if (req.kind === 'json') {
      self.postMessage({ type: 'status', text: `Analysing ${chat.messages.length.toLocaleString()} messages…` } satisfies LoadResponse);
    }
    const prep = prepare(chat);
    const an = analyze(prep, prep.monthStart, prep.monthEnd);
    const { graph, clusters } = buildInitialWordGraph(prep, {
      maxNodes: req.maxNodes,
      clusterNodes: Math.max(400, req.maxNodes * 2),
      neighbours: 4,
      person: null,
    });
    self.postMessage({ type: 'done', prep, an, graph, clusters } satisfies LoadResponse);
  } catch (err) {
    self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies LoadResponse);
  }
};
