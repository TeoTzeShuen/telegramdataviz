// The hero: a glowing force-directed word co-occurrence network on canvas (force-graph / d3-force).
//
// Animation notes: clusters keep a stable identity (colour + anchor) across range changes by matching
// them to the previous clusters by shared words; sizes, colours and label opacity are tweened per frame;
// words that leave fade out as "ghosts" and new words/links fade in. Wheel zoom is our own smooth,
// cursor-anchored zoom (d3-zoom's ctrl+wheel steps are 10x too big).
import { forceCollide, forceX, forceY, interpolateLab } from 'd3';
import ForceGraph from 'force-graph';
import { PALETTE, type Prepared } from '../stats/prepare';
import type { WordGraph, WordLink, WordNode } from '../stats/wordgraph';
import { fmt, esc } from './format';
import { hideTip, showTip, tipRow } from './tooltip';

export type ColorMode = 'cluster' | 'speaker';

interface WNode extends WordNode {
  x?: number; y?: number; vx?: number; vy?: number; fx?: number; fy?: number;
  r: number;        // target radius
  dr: number;       // displayed radius (tweened)
  vis: number;      // displayed opacity 0..1 (fade in)
  la: number;       // pill label opacity (tweened)
  rank: number;
  color: string;    // displayed colour (tweened)
  c0: string; c1: string; ct: number; // colour tween from c0 to c1, progress ct 0..1
}
interface WLink extends Omit<WordLink, 'source' | 'target'> {
  source: string | WNode;
  target: string | WNode;
  norm: number;
  bucket: 0 | 1 | 2;
  born: number;
}
interface Ghost { x: number; y: number; r: number; color: string; vis: number }

const LINK_W = [0.5, 0.9, 1.3] as const;
const LINK_A = [0.14, 0.26, 0.4] as const;
const MAX_PLAIN_LABELS = 45;

const NEUTRAL = '#cfcbe0';
const OTHER_CLUSTER = '#8a86a0';
const endId = (e: string | WNode) => (typeof e === 'string' ? e : e.id);
const linkKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
const rgbaCache = new Map<string, string>();
const rgba = (hex: string, a: number) => {
  const key = hex + Math.round(a * 100);
  let v = rgbaCache.get(key);
  if (!v) {
    if (rgbaCache.size > 5000) rgbaCache.clear();
    const n = parseInt(hex.slice(1), 16);
    v = `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.round(a * 100) / 100})`;
    rgbaCache.set(key, v);
  }
  return v;
};

/**
 * Pre-rendered glow for a colour, with the same falloff as a per-node radial gradient (core colour out to
 * 0.4r, then fading to nothing at the glow radius). `scale` < 1 when the glow is capped on screen, so the
 * bright core keeps its size relative to the node. Colours are quantised so tweens don't flood the cache.
 */
const glowCache = new Map<string, HTMLCanvasElement>();
function glowSprite(hex: string, big: boolean, scale: number): HTMLCanvasElement {
  const n = parseInt(hex.slice(1), 16);
  const q = (v: number) => Math.min(255, Math.round(v / 12) * 12);
  const rgb = [q(n >> 16), q((n >> 8) & 255), q(n & 255)];
  const s = Math.max(0.05, Math.round(scale * 20) / 20);
  const key = `${rgb.join(',')}|${big ? 1 : 0}|${s}`;
  let c = glowCache.get(key);
  if (c) return c;
  if (glowCache.size > 800) glowCache.clear();
  const size = 128, R = size / 2;
  c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const inner = Math.min(0.9, 0.4 / (big ? 5.5 : 3.4) / s);
  const col = (al: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${al})`;
  const g = ctx.createRadialGradient(R, R, 0, R, R, R);
  g.addColorStop(0, col(big ? 0.6 : 0.32));
  g.addColorStop(inner, col(big ? 0.6 : 0.32));
  g.addColorStop(inner + (1 - inner) * 0.35, col(big ? 0.18 : 0.07));
  g.addColorStop(1, col(0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowCache.set(key, c);
  return c;
}

/** Pill text widths at a 10px font, measured once per word. */
const pillCache = new Map<string, { ww: number; cw: number }>();
function pillMetrics(ctx: CanvasRenderingContext2D, word: string, count: string): { ww: number; cw: number } {
  const key = word + '\u0000' + count;
  let m = pillCache.get(key);
  if (!m) {
    const font = ctx.font;
    ctx.font = '500 10px "Geist Mono Variable", monospace';
    const ww = ctx.measureText(word).width;
    ctx.font = '10px "Geist Mono Variable", monospace';
    m = { ww, cw: ctx.measureText(count).width };
    ctx.font = font;
    pillCache.set(key, m);
  }
  return m;
}
/** d3 interpolators return rgb() strings; normalise to hex so rgba() above works. */
const toHex = (c: string) => {
  if (c.startsWith('#')) return c;
  const m = c.match(/\d+/g)!.map(Number);
  return '#' + m.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('');
};
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const allowZoom = (e: MouseEvent) => e.type !== 'wheel' && e.type !== 'dblclick';

export class WordMap {
  private fg: ForceGraph<WNode, WLink>;
  private nodes = new Map<string, WNode>();
  private links: WLink[] = [];
  private linkBorn = new Map<string, number>();
  private ghosts: Ghost[] = [];
  private adj = new Map<string, Set<string>>();
  private hover: WNode | null = null;
  private selected: string | null = null;
  private community: number | null = null;
  private mode: ColorMode = 'cluster';
  private fitted = false;
  private lastFrame = performance.now();
  private dt = 0.016;
  /** word -> stable cluster id from the previous data, so clusters keep colour and position. */
  private clusterOf = new Map<string, number>();
  private spread = 200;
  // smooth wheel zoom
  private targetK: number | null = null;
  private zoomAt = { x: 0, y: 0 };
  private zoomRaf = 0;
  // redraw scheduling: see wake() and run()
  private awake = false;
  private moving = false;
  private fadeUntil = 0;
  private onScreen = true;
  private paused = false;
  private observers: (ResizeObserver | IntersectionObserver)[] = [];

  constructor(private el: HTMLElement, private prep: Prepared, private onSelect: (word: string | null) => void) {
    this.observers.push(drawStars(el.parentElement!.querySelector<HTMLCanvasElement>('canvas.stars')!));
    this.fg = new ForceGraph<WNode, WLink>(el)
      .backgroundColor('rgba(0,0,0,0)')
      .nodeId('id')
      .nodeVal((n) => n.r * n.r)
      .nodeRelSize(1)
      .nodeCanvasObject((n, ctx, k) => this.paintNode(n, ctx, k))
      .nodePointerAreaPaint((n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, n.dr + 4, 0, Math.PI * 2);
        ctx.fill();
      })
      .onRenderFramePre((ctx) => this.frame(ctx))
      .onRenderFramePost((ctx, k) => this.paintLabels(ctx, k))
      .linkCurvature(0.18)
      .linkColor((l) => this.linkColor(l))
      .linkWidth((l) => (this.isFocusLink(l) ? 1.4 : LINK_W[l.bucket]))
      .linkDirectionalParticles((l) => (this.isFocusLink(l) ? 2 : 0))
      .linkDirectionalParticleWidth(2.6)
      .linkDirectionalParticleSpeed(0.006)
      .linkDirectionalParticleColor(() => '#e8ffb0')
      .cooldownTicks(500)
      .d3AlphaDecay(0.018)
      .d3VelocityDecay(0.45)
      // d3-zoom keeps drag-to-pan; wheel and double-click zoom are handled by us
      .enableZoomInteraction(allowZoom)
      .onNodeHover((n) => {
        this.hover = n ?? null;
        this.wake();
        el.style.cursor = n ? 'pointer' : 'grab';
        if (!n) hideTip();
      })
      .onNodeClick((n) => this.onSelect(n.id === this.selected ? null : n.id))
      .onBackgroundClick(() => this.onSelect(null))
      .onEngineStop(() => {
        if (!this.fitted) {
          this.fitted = true;
          this.fit(1200);
        }
      });
    el.addEventListener('mousemove', (e) => {
      if (this.hover) showTip(e, this.tipHtml(this.hover));
    });
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });

    const same = (l: WLink) => (l.source as WNode).community === (l.target as WNode).community;
    this.fg.d3Force('charge')!.strength((n: WNode) => -28 - n.r * 6).distanceMax(320);
    this.fg.d3Force('link')!
      .distance((l: WLink) => (same(l) ? 18 + (1 - l.norm) * 40 : 110))
      .strength((l: WLink) => (same(l) ? 0.25 + l.norm * 0.5 : 0.015));
    this.fg.d3Force('collide', forceCollide<WNode>((n) => n.r + 3));
    // no centring force: it re-centres the whole graph in one jump whenever words come and go;
    // the cluster anchors below keep it centred instead
    this.fg.d3Force('center', null);
    // speed limit: force-graph fully reheats on every data change, so cap how far a node may move per
    // tick (after all forces have run) and nodes glide to their new places instead of snapping
    this.fg.onEngineTick(() => this.limitSpeed(3));
    // each cluster is pulled toward its own anchor so the communities read as separate constellations
    this.fg.d3Force('x', forceX<WNode>((n) => this.anchor(n.community)[0]).strength(0.07));
    this.fg.d3Force('y', forceY<WNode>((n) => this.anchor(n.community)[1]).strength(0.07));

    const ro = new ResizeObserver(() => this.fg.width(el.clientWidth).height(el.clientHeight));
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      this.onScreen = e.isIntersecting;
      this.run();
    });
    io.observe(el);
    this.observers.push(ro, io);
    document.addEventListener('visibilitychange', this.run);
    if (import.meta.env.DEV) (window as unknown as { __wordmap: unknown }).__wordmap = this; // for browser checks
  }

  /** Stop everything: render loop, zoom animation, observers and caches (before the dashboard is replaced). */
  destroy(): void {
    cancelAnimationFrame(this.zoomRaf);
    for (const o of this.observers) o.disconnect();
    document.removeEventListener('visibilitychange', this.run);
    // Clear callbacks and forces before _destructor so force-graph's throttled shadow-canvas timer
    // cannot keep this WordMap (and the dashboard closure / Prepared chat) alive after teardown.
    const noop = () => {};
    this.fg
      .cooldownTicks(0)
      .enablePointerInteraction(false)
      .enableZoomInteraction(false)
      .nodeVal(1)
      .nodeCanvasObject(noop)
      .nodePointerAreaPaint(noop)
      .onRenderFramePre(noop)
      .onRenderFramePost(noop)
      .linkColor('')
      .linkWidth(0)
      .linkDirectionalParticles(0)
      .linkDirectionalParticleColor('')
      .onNodeHover(noop)
      .onNodeClick(noop)
      .onBackgroundClick(noop)
      .onEngineTick(noop)
      .onEngineStop(noop)
      .d3Force('charge', null)
      .d3Force('link', null)
      .d3Force('collide', null)
      .d3Force('x', null)
      .d3Force('y', null)
      ._destructor();
    this.el.innerHTML = '';
    this.onSelect = noop;
    this.prep = null!;
    this.nodes.clear();
    this.links = [];
    this.byRank = [];
    this.adj.clear();
    this.clusterOf.clear();
    this.linkBorn.clear();
    this.ghosts = [];
    glowCache.clear();
    pillCache.clear();
    rgbaCache.clear();
    hideTip();
    if (import.meta.env.DEV) delete (window as unknown as { __wordmap?: unknown }).__wordmap;
  }

  /**
   * Repaint every frame until all tweens have settled (checked at the end of paintLabels). At rest
   * force-graph only repaints by itself: while the simulation runs, on zoom/pan, and while particles fly.
   */
  private wake(): void {
    if (this.awake) return;
    this.awake = true;
    this.lastFrame = performance.now() - 16; // the first frame after a rest steps like any other
    this.fg.autoPauseRedraw(false);
  }

  /** No render loop at all while the map is scrolled out of view or the tab is hidden. */
  private run = () => {
    const on = this.onScreen && !document.hidden;
    if (on === !this.paused) return;
    this.paused = !on;
    if (on) {
      this.lastFrame = performance.now() - 16;
      this.fg.resumeAnimation();
    } else this.fg.pauseAnimation();
  };

  /** Anchor for a stable cluster id: sunflower spiral, low ids (the biggest clusters at first) near the middle. */
  private anchor(c: number): [number, number] {
    if (c === 0) return [0, 0];
    const r = this.spread * Math.sqrt((c + 0.3) / 12);
    const a = c * 2.39996;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  /** Map this graph's Louvain communities onto the previous stable ids by shared (count-weighted) words. */
  private stableClusters(g: WordGraph): Map<number, number> {
    const overlap = new Map<string, number>();
    const size = new Map<number, number>();
    for (const n of g.nodes) {
      size.set(n.community, (size.get(n.community) ?? 0) + n.count);
      const prev = this.clusterOf.get(n.id);
      if (prev !== undefined) {
        const k = `${n.community}:${prev}`;
        overlap.set(k, (overlap.get(k) ?? 0) + n.count);
      }
    }
    const map = new Map<number, number>();
    const used = new Set<number>();
    const pairs = [...overlap].map(([k, v]) => { const [c, d] = k.split(':').map(Number); return { c, d, v }; }).sort((a, b) => b.v - a.v);
    for (const p of pairs) if (!map.has(p.c) && !used.has(p.d)) { map.set(p.c, p.d); used.add(p.d); }
    let free = 0;
    for (const [c] of [...size].filter(([c]) => !map.has(c)).sort((a, b) => b[1] - a[1])) {
      while (used.has(free)) free++;
      map.set(c, free);
      used.add(free);
    }
    return map;
  }

  setData(g: WordGraph): void {
    const now = performance.now();
    this.spread = 16 * Math.sqrt(Math.max(60, g.nodes.length)) * 1.15;
    const stable = this.stableClusters(g);
    const max = Math.max(1, ...g.nodes.map((n) => n.count));
    const ranked = [...g.nodes].sort((a, b) => b.count - a.count);
    const rank = new Map(ranked.map((n, i) => [n.id, i]));
    const maxW = Math.max(1e-9, ...g.links.map((l) => l.weight));
    this.adj = new Map(g.nodes.map((n) => [n.id, new Set<string>()]));
    for (const l of g.links) {
      this.adj.get(l.source)!.add(l.target);
      this.adj.get(l.target)!.add(l.source);
    }

    // words that disappear fade out where they are
    const keep = new Set(g.nodes.map((n) => n.id));
    for (const [id, n] of this.nodes) {
      if (!keep.has(id) && Number.isFinite(n.x) && Number.isFinite(n.y)) this.ghosts.push({ x: n.x!, y: n.y!, r: n.dr, color: n.color, vis: n.vis });
    }

    const next = new Map<string, WNode>();
    for (const n of g.nodes) {
      const old = this.nodes.get(n.id);
      const community = stable.get(n.community)!;
      const node = Object.assign(old ?? ({ dr: 0, vis: 0, la: 0, color: '', c0: '', c1: '', ct: 1 } as unknown as WNode), n, {
        community,
        r: 2.6 + 15 * Math.sqrt(n.count / max),
        rank: rank.get(n.id)!,
      });
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
        // spawn new words next to a neighbour that is already placed, else at their cluster's anchor
        const nb = [...this.adj.get(n.id)!].map((id) => this.nodes.get(id)).find((x) => Number.isFinite(x?.x) && Number.isFinite(x?.y));
        const [ax, ay] = nb ? [nb.x!, nb.y!] : this.anchor(community);
        node.x = ax + (Math.random() - 0.5) * 30;
        node.y = ay + (Math.random() - 0.5) * 30;
        node.vx = node.vy = 0;
      }
      next.set(n.id, node);
    }
    this.nodes = next;
    this.byRank = [...next.values()].sort((p, q) => q.rank - p.rank); // small first, so big labels end on top
    this.clusterOf = new Map([...next.values()].map((n) => [n.id, n.community]));

    const born = new Map<string, number>();
    this.links = g.links.map((l) => {
      const key = linkKey(l.source, l.target);
      const b = this.linkBorn.get(key) ?? now;
      born.set(key, b);
      const norm = l.weight / maxW;
      const bucket: 0 | 1 | 2 = norm < 0.33 ? 0 : norm < 0.66 ? 1 : 2;
      return { ...l, norm, bucket, born: b };
    });
    this.linkBorn = born;
    if (this.links.some((l) => l.born === now)) this.fadeUntil = now + 900;

    this.recolor();
    if (this.selected && !this.nodes.has(this.selected)) this.selected = null;
    this.fg.graphData({ nodes: [...this.nodes.values()], links: this.links });
    this.wake();
  }

  setMode(mode: ColorMode): void {
    this.mode = mode;
    this.recolor();
    this.wake();
  }

  select(word: string | null): void {
    this.selected = word;
    this.wake();
    const n = word ? this.nodes.get(word) : null;
    if (n?.x !== undefined) {
      // picked from a section below: the camera tween should run while the page scrolls back up
      this.fg.resumeAnimation();
      this.paused = false;
      const k = Math.max(this.fg.zoom(), 1.6);
      // keep the node clear of the side card on the right
      this.fg.centerAt(n.x + 180 / k, n.y, 900);
      this.fg.zoom(k, 900);
    }
  }

  highlightCommunity(c: number | null): void {
    this.community = c;
    this.wake();
  }

  has(word: string): boolean {
    return this.nodes.has(word);
  }

  neighbours(word: string): string[] {
    return [...(this.adj.get(word) ?? [])].sort((a, b) => (this.nodes.get(b)?.count ?? 0) - (this.nodes.get(a)?.count ?? 0));
  }

  /** Zoom buttons: same smooth zoom as the wheel, around the middle of the map. */
  zoomBy(f: number): void {
    this.zoomTo((this.targetK ?? this.fg.zoom()) * f, this.el.clientWidth / 2, this.el.clientHeight / 2);
  }

  /** Fit the network into the free area between the overlays. */
  fit(ms = 800): void {
    const ns = [...this.nodes.values()].filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y));
    if (!ns.length) return;
    const W = this.el.clientWidth, H = this.el.clientHeight;
    const x0 = Math.min(...ns.map((n) => n.x! - n.r)), x1 = Math.max(...ns.map((n) => n.x! + n.r));
    const y0 = Math.min(...ns.map((n) => n.y! - n.r)), y1 = Math.max(...ns.map((n) => n.y! + n.r));
    // free area: right of the headline/controls, left of the side card, above the scrubber
    const left = Math.min(360, W * 0.25), right = W - 420, top = 40, bottom = H - 100;
    const k = Math.min((right - left) / (x1 - x0), (bottom - top) / (y1 - y0), 3);
    const sx = (left + right) / 2, sy = (top + bottom) / 2; // where the bbox centre should land on screen
    this.fg.zoom(k, ms);
    this.fg.centerAt((x0 + x1) / 2 + (W / 2 - sx) / k, (y0 + y1) / 2 + (H / 2 - sy) / k, ms);
  }

  clusterInfo(): { c: number; color: string; label: string }[] {
    const byC = new Map<number, WNode[]>();
    for (const n of this.nodes.values()) byC.set(n.community, [...(byC.get(n.community) ?? []), n]);
    const total = (ns: WNode[]) => ns.reduce((s, n) => s + n.count, 0);
    return [...byC].sort((a, b) => total(b[1]) - total(a[1])).slice(0, 8).map(([c, ns]) => ({
      c,
      color: PALETTE[c] ?? OTHER_CLUSTER,
      label: ns.sort((a, b) => b.count - a.count).slice(0, 3).map((n) => n.id).join(' · '),
    }));
  }

  private limitSpeed(max: number): void {
    for (const n of this.nodes.values()) {
      const p = n as WNode & { px?: number; py?: number };
      if (p.px !== undefined && p.fx === undefined) {
        const dx = n.x! - p.px, dy = n.y! - p.py!;
        const d = Math.hypot(dx, dy);
        if (d > max) {
          const s = max / d;
          n.x = p.px + dx * s;
          n.y = p.py! + dy * s;
          n.vx! *= s;
          n.vy! *= s;
        }
      }
      p.px = n.x;
      p.py = n.y;
    }
  }

  // ---------- zoom ----------

  private onWheel(e: WheelEvent): void {
    if (!(e.ctrlKey || e.metaKey)) return; // plain wheel scrolls the page
    e.preventDefault();
    const rect = this.el.getBoundingClientRect();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    // trackpad pinch sends many small deltas, a mouse wheel ~100 per notch (≈ 11% per notch)
    const rate = Math.abs(dy) < 30 ? 0.01 : 0.0012;
    this.zoomTo((this.targetK ?? this.fg.zoom()) * Math.exp(-dy * rate), e.clientX - rect.left, e.clientY - rect.top);
  }

  private zoomTo(k: number, sx: number, sy: number): void {
    this.targetK = Math.max(0.15, Math.min(14, k));
    this.zoomAt = { x: sx, y: sy };
    if (!this.zoomRaf) this.zoomRaf = requestAnimationFrame(this.zoomStep);
  }

  private zoomStep = () => {
    const t = this.targetK!;
    const k = this.fg.zoom();
    const next = reduceMotion ? t : k * Math.pow(t / k, 0.2); // ease in log space
    const before = this.fg.screen2GraphCoords(this.zoomAt.x, this.zoomAt.y);
    this.fg.zoom(next);
    const after = this.fg.screen2GraphCoords(this.zoomAt.x, this.zoomAt.y);
    const c = this.fg.centerAt();
    this.fg.centerAt(c.x + before.x - after.x, c.y + before.y - after.y); // keep the point under the cursor still
    if (Math.abs(Math.log(t / next)) > 0.002) this.zoomRaf = requestAnimationFrame(this.zoomStep);
    else {
      this.zoomRaf = 0;
      this.targetK = null;
    }
  };

  // ---------- painting ----------
  //
  // Performance: everything per-frame is computed once in frame() (focus set, viewport bounds), glows are
  // cached sprites (no gradient objects per node per frame) capped in on-screen size, off-screen nodes
  // and labels are skipped, and text is drawn in batches so the canvas font is set a handful of times.

  private f: Set<string> | null = null;
  private center: string | undefined;
  private view = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
  private byRank: WNode[] = [];

  /** Per-frame tweening and caches (runs before links and nodes are drawn), plus fading ghosts. */
  private frame(ctx: CanvasRenderingContext2D): void {
    const now = performance.now();
    this.dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.center = this.selected ?? this.hover?.id;
    this.f = this.computeFocus();
    const p0 = this.fg.screen2GraphCoords(0, 0), p1 = this.fg.screen2GraphCoords(this.el.clientWidth, this.el.clientHeight);
    this.view = { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y };

    this.moving = now < this.fadeUntil;
    const a = reduceMotion ? 1 : 1 - Math.exp(-this.dt * 7); // exponential approach, frame-rate independent
    for (const n of this.nodes.values()) {
      n.dr += (n.r - n.dr) * a;
      if (Math.abs(n.r - n.dr) < 0.05) n.dr = n.r;
      else this.moving = true;
      n.vis += (1 - n.vis) * a;
      if (1 - n.vis < 0.005) n.vis = 1;
      else this.moving = true;
      if (n.ct < 1) {
        n.ct = Math.min(1, n.ct + (reduceMotion ? 1 : this.dt * 2.2));
        n.color = toHex(interpolateLab(n.c0, n.c1)(ease(n.ct)));
        if (n.ct < 1) this.moving = true;
      }
    }
    this.ghosts = this.ghosts.filter((g) => (g.vis -= this.dt * 2.5) > 0.02);
    if (this.ghosts.length) this.moving = true;
    for (const g of this.ghosts) {
      ctx.globalAlpha = g.vis * 0.8;
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r * (0.6 + 0.4 * g.vis), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private visible(x: number, y: number, pad: number): boolean {
    const v = this.view;
    return x + pad >= v.x0 && x - pad <= v.x1 && y + pad >= v.y0 && y - pad <= v.y1;
  }

  private computeFocus(): Set<string> | null {
    if (this.center) return new Set([this.center, ...(this.adj.get(this.center) ?? [])]);
    if (this.community !== null) return new Set([...this.nodes.values()].filter((n) => n.community === this.community).map((n) => n.id));
    return null;
  }

  private isFocusLink(l: WLink): boolean {
    const c = this.selected ?? this.hover?.id;
    return !!c && (endId(l.source) === c || endId(l.target) === c);
  }

  private linkColor(l: WLink): string {
    const color = (typeof l.source === 'string' ? this.nodes.get(l.source)?.color : l.source.color) || NEUTRAL;
    let fade = 1;
    if (this.lastFrame < this.fadeUntil) {
      const age = this.lastFrame - l.born;
      if (age < 900) fade = Math.max(0, Math.round((age / 900) * 5) / 5);
    }
    if (this.isFocusLink(l)) return rgba('#e8ffb0', 0.75 * fade);
    const f = this.f;
    if (f && !(f.has(endId(l.source)) && f.has(endId(l.target)))) return rgba(color, 0.03 * fade);
    return rgba(color, LINK_A[l.bucket] * fade);
  }

  private recolor(): void {
    const people = this.prep.people;
    for (const n of this.nodes.values()) {
      let c: string;
      if (this.mode === 'cluster') {
        c = PALETTE[n.community] ?? OTHER_CLUSTER;
      } else if (people.length === 2) {
        // diverging: person 0 colour ← neutral → person 1 colour
        const s = n.count ? n.byPerson[1] / n.count : 0.5;
        c = toHex(s < 0.5 ? interpolateLab(people[0].color, NEUTRAL)(s * 2) : interpolateLab(NEUTRAL, people[1].color)((s - 0.5) * 2));
      } else {
        let best = 0;
        for (let i = 1; i < n.byPerson.length; i++) if (n.byPerson[i] > n.byPerson[best]) best = i;
        const dom = n.count ? n.byPerson[best] / n.count : 0;
        const base = 1 / people.length;
        c = toHex(interpolateLab(NEUTRAL, people[best].color)(Math.min(1, ((dom - base) / (1 - base)) * 1.6)));
      }
      if (!n.color) {
        n.color = n.c0 = n.c1 = c; // brand new: no tween
        n.ct = 1;
      } else if (c !== n.c1) {
        n.c0 = n.color;
        n.c1 = c;
        n.ct = 0;
      }
    }
  }

  private paintNode(n: WNode, ctx: CanvasRenderingContext2D, k: number): void {
    const x = n.x!, y = n.y!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || n.dr < 0.3) return;
    const isCenter = n.id === this.center;
    const big = n.rank < 10 || isCenter;
    const r = n.dr;
    // glow, capped near 150 css px on screen so zooming in doesn't fill the screen with additive blending
    const full = r * (big ? 5.5 : 3.4);
    const gr = Math.min(full, Math.max(150 / k, r * 2.6)); // but always a visible halo around the core
    if (!this.visible(x, y, Math.max(gr, r * 3))) return;
    const inFocus = !this.f || this.f.has(n.id);
    ctx.globalAlpha = (inFocus ? 1 : 0.12) * n.vis;

    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(n.color, big, gr / full), x - gr, y - gr, gr * 2, gr * 2);
    ctx.globalCompositeOperation = 'source-over';

    // rings around the biggest words
    if (n.rank < 3 || isCenter) {
      ctx.strokeStyle = rgba(n.color, 0.22);
      ctx.lineWidth = 1 / k;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
      ctx.moveTo(x + r * 2.9, y);
      ctx.arc(x, y, r * 2.9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // core
    ctx.fillStyle = n.color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (n.rank < 8 || isCenter) {
      ctx.fillStyle = '#fbfaff';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Labels go on top of every node: drawn in screen space at constant font size so zooming doesn't thrash glyph caches. */
  private paintLabels(ctx: CanvasRenderingContext2D, k: number): void {
    const f = this.f;
    const center = this.center;
    const a = reduceMotion ? 1 : 1 - Math.exp(-this.dt * 9);
    const pills: WNode[] = [];
    const plain: WNode[] = [];
    const rankCap = 45 * k * k;
    for (const n of this.byRank) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      const inFocus = !f || f.has(n.id);
      const wantPill = n.id === center || (f ? inFocus && (f.size < 40 || n.rank < 14) : n.rank < 14);
      const targetLa = wantPill ? 1 : 0;
      n.la += (targetLa - n.la) * a;
      if (Math.abs(targetLa - n.la) < 0.01) n.la = targetLa;
      else this.moving = true;
      if (!this.visible(n.x!, n.y!, 160 / k)) continue;
      if (n.la > 0.02 && n.id !== center) pills.push(n);
      if (wantPill || !inFocus || n.rank >= rankCap) continue;
      plain.push(n);
    }

    // Switch to screen CSS pixels (preserving the backing-store scale dpr = m.a / k) so ctx.font stays constant across zoom
    const m = ctx.getTransform();
    const dpr = m.a / k;
    const tx = m.e / dpr, ty = m.f / dpr;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Keep only the top-ranked visible plain labels when zoomed in (byRank is ascending count, so biggest are at the end)
    const start = Math.max(0, plain.length - MAX_PLAIN_LABELS);
    if (start < plain.length) {
      ctx.font = '10.5px "Geist Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = rgba('#d9d5e8', f ? 0.95 : 0.6);
      for (let i = start; i < plain.length; i++) {
        const n = plain[i];
        ctx.globalAlpha = (1 - n.la) * n.vis;
        ctx.fillText(n.id, n.x! * k + tx, n.y! * k + ty + n.dr * k + 3);
      }
    }
    this.pills(ctx, pills, k, tx, ty, false);
    const c = center ? this.nodes.get(center) : undefined;
    if (c?.x !== undefined) this.pills(ctx, [c], k, tx, ty, true);
    ctx.restore();
    ctx.globalAlpha = 1;
    if (this.awake && !this.moving) {
      this.awake = false;
      this.fg.autoPauseRedraw(true);
    }
  }

  /** Draw pill labels in screen space in three batched passes (backgrounds, words, counts) with constant 10px font. */
  private pills(ctx: CanvasRenderingContext2D, ns: WNode[], k: number, tx: number, ty: number, strong: boolean): void {
    if (!ns.length) return;
    const padX = 7, gap = 6, h = 18;
    const geo = ns.map((n) => {
      const m = pillMetrics(ctx, n.id.toUpperCase(), fmt(n.count));
      return { n, ww: m.ww, cw: m.cw, x: n.x! * k + tx + n.dr * k + 7, y: n.y! * k + ty, alpha: strong ? 1 : n.la * n.vis };
    });
    ctx.lineWidth = 1;
    for (const g of geo) {
      ctx.globalAlpha = g.alpha;
      ctx.fillStyle = strong ? 'rgba(30,26,44,0.95)' : 'rgba(14,12,22,0.86)';
      ctx.strokeStyle = strong ? rgba(g.n.color, 0.9) : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(g.x, g.y - h / 2, padX * 2 + g.ww + gap + g.cw, h, h / 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '500 10px "Geist Mono Variable", monospace';
    ctx.fillStyle = '#f3f1f8';
    for (const g of geo) {
      ctx.globalAlpha = g.alpha;
      ctx.fillText(g.n.id.toUpperCase(), g.x + padX, g.y + 0.5);
    }
    ctx.font = '10px "Geist Mono Variable", monospace';
    ctx.fillStyle = '#8f8aa3';
    for (const g of geo) {
      ctx.globalAlpha = g.alpha;
      ctx.fillText(fmt(g.n.count), g.x + padX + g.ww + gap, g.y + 0.5);
    }
  }

  private tipHtml(n: WNode): string {
    const ppl = this.prep.people;
    const rows = n.byPerson
      .map((c, i) => ({ c, i }))
      .filter((r) => r.c > 0)
      .sort((a, b) => b.c - a.c)
      .slice(0, 5)
      .map((r) => tipRow(ppl[r.i].color, esc(ppl[r.i].name), fmt(r.c)))
      .join('');
    return `<div class="t">${esc(n.id)} · ${fmt(n.count)}×</div>${rows}`;
  }
}

/** Static starfield behind the graph. */
function drawStars(canvas: HTMLCanvasElement): ResizeObserver {
  const paint = () => {
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width * devicePixelRatio;
    canvas.height = r.height * devicePixelRatio;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(devicePixelRatio, devicePixelRatio);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 340; i++) {
      const x = rnd() * r.width, y = rnd() * r.height, s = rnd();
      ctx.fillStyle = `rgba(220,215,255,${0.08 + s * 0.35})`;
      ctx.beginPath();
      ctx.arc(x, y, s < 0.92 ? 0.7 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  paint();
  const ro = new ResizeObserver(paint);
  ro.observe(canvas);
  return ro;
}
