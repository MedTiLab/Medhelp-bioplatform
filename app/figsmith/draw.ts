// Drawing for MCP clients. Every object is one of FigSmith's own, made by its own functions, checked by
// its own validation and kept in its undo history. Lengths are millimetres from the top left of the page.
import { docStore, openDocInNewTab, studio } from '@figsmith/web/state/studio';
import { exportFigure, importTabularAsEditablePlot, mediaFor } from '@figsmith/web/state/actions';
import { engine } from '@figsmith/web/bridge/engine';
import { creditFor, ensureIconSvg, hydrateWebCatalog, iconById, retainPlacedIconSvg, searchIcons } from '@figsmith/web/catalog/catalog';
import { parseTabularData, type PlotChartType } from '@figsmith/web/interop/universalImport';
import { exportPng } from '@figsmith/web/render/exportFigure';
import { mm3 } from '@figsmith/web/scene/canonical';
import { emptyDoc, insertEdits, makeConnector, makeDna, makeIcon, makeLabware, makeMembrane, makePanel, makePlate, makeShape, makeText, makeVectorPath, uniqueId } from '@figsmith/web/scene/factory';
import { hasPose, localBox, parentMap, portPoint, poseMatrix, textLocalBox, transformBox, worldBounds } from '@figsmith/web/scene/geometry';
import { JOURNAL_SPECS, artboardFor } from '@figsmith/web/scene/registry';
import { validateDoc } from '@figsmith/web/scene/validate';
import type { Drawing } from './commands';
import { applyEdits } from '@figsmith/web/scene/store';
import type { Edit, FigSmithDocV1, GroupNode, Id, LabwareKind, Paint, PlateFormat, Point, Preset, SceneNode, ShapeNode, TextNode } from '@figsmith/web/scene/types';

type Look = Omit<NonNullable<Drawing['change']>[number], 'id'>;
const SHAPES = ['rect', 'ellipse', 'line', 'polygon', 'star', 'bracket', 'callout'], LABWARE = ['tube', 'flask', 'beaker', 'syringe', 'dish'];
const EM = 25.4 / 72;

const pen = document.createElement('canvas').getContext('2d')!;
function paint(value: string): Paint | null {
  if (/^(none|transparent)$/i.test(value)) return null;
  if (value === 'stroke' || /^slot[1-6]$/.test(value)) return value as Paint;
  pen.fillStyle = '#010203'; pen.fillStyle = value;
  const hex = String(pen.fillStyle);
  if (!/^#[0-9a-f]{6}$/i.test(hex) || hex === '#010203' && value.toLowerCase() !== '#010203') throw new Error('不认识颜色 ' + value + '，请用 #RRGGBB。');
  return hex.toUpperCase();
}
const solid = (value: string) => { const p = paint(value); if (!p) throw new Error('文字需要一个颜色。'); return p; };
const active = () => { const s = studio.get(); return s.hasActiveDoc && s.view === 'studio'; };
const needDoc = () => { if (!active()) throw new Error('还没有打开的图。请先用 new 新建一张。'); };
function preset(value: string): Preset {
  if (!Object.hasOwn(JOURNAL_SPECS, value)) throw new Error('没有版式 ' + value + '。可选 ' + Object.keys(JOURNAL_SPECS).join('、'));
  return value as Preset;
}
function board(doc: FigSmithDocV1, p: { preset?: string; width?: number; height?: number; background?: string }): Edit[] {
  if (!p.preset && !p.width && !p.height && !p.background) return [];
  const name = p.preset ? preset(p.preset) : doc.journalPreset;
  const base = p.preset ? artboardFor(name, p.height ?? doc.artboard.heightMm) : doc.artboard;
  return [{ op: 'layout', preset: name, artboard: { ...base, ...(p.width ? { widthMm: mm3(p.width) } : {}), ...(p.height ? { heightMm: mm3(p.height) } : {}),
    ...(p.background ? { backgroundHex: /dark|0f172a|black|#000/i.test(p.background) ? '#0F172A' : '#FFFFFF' } : {}) } }];
}

/** Centres a label inside its shape, both in the coordinates of the group that holds them. */
function centre(text: TextNode, shape: ShapeNode): TextNode {
  const lines = text.runs.reduce((n, r) => n + r.text.split('\n').length - 1, 1), em = text.fontPt * EM, h = em * 1.2 * (lines - 1) + em;
  return { ...text, align: 'center', originMm: [mm3(shape.originMm[0] + shape.widthMm / 2), mm3(shape.originMm[1] + shape.heightMm / 2 - h / 2 + em * 0.8)] };
}
function dress<T extends SceneNode>(node: T, p: Look): T {
  const n = { ...node } as SceneNode;
  if (p.name) n.name = p.name.slice(0, 120);
  if (p.opacity !== undefined) n.opacity = p.opacity;
  if (hasPose(n) && p.rotate !== undefined) n.rotationDeg = p.rotate;
  if (n.type === 'text') {
    if (p.text !== undefined) n.runs = [{ ...(n.runs[0] ?? { bold: false, italic: false, baseline: 'normal', ink: '#000000' }), text: p.text }];
    n.runs = n.runs.map(r => ({ ...r, bold: p.bold ?? r.bold, italic: p.italic ?? r.italic, ink: p.color ? solid(p.color) : r.ink }));
    if (p.size) n.fontPt = p.size;
    if (p.align) n.align = p.align;
  } else if (n.type === 'shape' || n.type === 'vector_path') {
    if (p.fill) n.fill = paint(p.fill);
    if (p.stroke) n.stroke = paint(p.stroke);
    if (p.strokeWidth !== undefined) n.strokePt = p.strokeWidth;
    if (n.type === 'shape') {
      if (p.w !== undefined) n.widthMm = mm3(p.w);
      if (p.h !== undefined) n.heightMm = mm3(p.h);
      if (p.dash) n.strokeDash = p.dash;
      if (p.corner !== undefined && n.kind === 'rect') { n.radiusMm = mm3(Math.min(p.corner, n.widthMm / 2, n.heightMm / 2)); n.cornerRadiusMm = n.radiusMm; }
      if (p.sides && (n.kind === 'polygon' || n.kind === 'star')) n.sides = Math.max(3, Math.round(p.sides));
    } else if (p.dash === 'solid') delete n.dash;
    else if (p.dash) n.dash = p.dash === 'dashed' ? [1.6, 1] : [0.3, 0.8];
  } else if (n.type === 'connector') {
    if (p.stroke || p.color) n.stroke = solid((p.stroke ?? p.color)!);
    if (p.strokeWidth !== undefined) n.strokePt = p.strokeWidth;
    if (p.label !== undefined || p.text !== undefined) n.badge = p.label ?? p.text;
    if (p.kind) n.kind = p.kind;
    if (p.route) n.route = p.route;
    if (p.bend!==undefined) n.bendMm = p.bend;
  } else if ('widthMm' in n) {
    if (p.w !== undefined) n.widthMm = mm3(p.w);
    if (p.h !== undefined && 'heightMm' in n) n.heightMm = mm3(p.h);
  } else if (n.type === 'group' && n.panel) n.panel = { ...n.panel, frame: { ...n.panel.frame, ...(p.w ? { w: mm3(p.w) } : {}), ...(p.h ? { h: mm3(p.h) } : {}) } };
  return n as T;
}

function describe(doc: FigSmithDocV1, id: Id, pm = parentMap(doc)) {
  const n = doc.nodes[id], b = worldBounds(doc, id, pm), parent = pm.get(id)?.parent;
  const words = n.type === 'text' ? n.runs.map(r => r.text).join('') : n.type === 'group' ? n.children.map(c => doc.nodes[c]).flatMap(c => c?.type === 'text' ? [c.runs.map(r => r.text).join('')] : []).join(' | ').slice(0, 200) : undefined;
  return { id, type: n.type === 'shape' ? n.kind : n.type === 'group' && n.panel ? 'panel ' + n.panel.letter : n.type, ...(n.name !== id ? { name: n.name } : {}),
    ...(words ? { text: words } : {}), ...(n.type==='text'?{color:n.runs[0]?.ink,size:n.fontPt,bold:n.runs[0]?.bold}:{}), ...(n.type === 'icon' ? { icon: n.iconId } : {}), ...(n.type === 'connector' ? { from: n.from.nodeId, to: n.to.nodeId, kind: n.kind, route:n.route, label:n.badge, stroke:n.stroke, strokeWidth:n.strokePt } : {}),
    ...(b ? { box: [b.x, b.y, b.w, b.h].map(v => Math.round(v * 10) / 10) } : {}), ...(parent ? { in: parent } : {}) };
}
function problems(doc: FigSmithDocV1, ids: Id[]) {
  const pm = parentMap(doc), touched = new Set(ids), out: string[] = [], { widthMm, heightMm } = doc.artboard, texts: { id: Id; words: string; b: { x: number; y: number; w: number; h: number } }[] = [];
  const min = JOURNAL_SPECS[doc.journalPreset].minFontPt;
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (n.type !== 'text' && !touched.has(id)) continue;
    const b = worldBounds(doc, id, pm);
    if (!b) continue;
    const parent = pm.get(id)?.parent, group = parent && doc.nodes[parent];
    if (touched.has(id) && group && group.type === 'group' && group.panel && hasPose(n)) {
      const f = group.panel.frame, local = transformBox(poseMatrix(n), localBox(doc,n));
      if (local.x < f.x - 0.05 || local.y < f.y - 0.05 || local.x + local.w > f.x + f.w + 0.05 || local.y + local.h > f.y + f.h + 0.05)
        out.push(id + ' 超出面板 ' + group.panel.letter);
    }
    if (touched.has(id) && (b.x < -0.05 || b.y < -0.05 || b.x + b.w > widthMm + 0.05 || b.y + b.h > heightMm + 0.05)) out.push(id + ' 超出画板');
    if (n.type !== 'text') continue;
    texts.push({ id, b, words: n.runs.map(r => r.text).join('') });
    if (touched.has(id) && n.fontPt < min) out.push(id + ' 字号 ' + n.fontPt + ' pt，低于该版式的 ' + min + ' pt');
    if (touched.has(id) && group && group.type === 'group' && !group.panel && group.children.length === 2) {
      const shape = group.children.map(c => doc.nodes[c]).find(c => c.type === 'shape');
      if (shape && textLocalBox(n).w > shape.widthMm) out.push(id + ' 文字比框宽');
      if (shape && textLocalBox(n).h > shape.heightMm) out.push(id + ' 文字比框高');
    }
  }
  for (const a of texts) if (touched.has(a.id)) for (const c of texts) if ((!touched.has(c.id) || a.id < c.id) &&
    Math.min(a.b.x + a.b.w, c.b.x + c.b.w) - Math.max(a.b.x, c.b.x) > 0.3 && Math.min(a.b.y + a.b.h, c.b.y + c.b.h) - Math.max(a.b.y, c.b.y) > 0.3)
    out.push('文字“' + a.words.slice(0, 20) + '”和“' + c.words.slice(0, 20) + '”重叠');
  return out.slice(0, 20);
}

/** The page as it would be exported, without the editor around it. */
async function portrait() {
  const doc = docStore.doc, dpi = 1400 / (Math.max(doc.artboard.widthMm, doc.artboard.heightMm) / 25.4);
  const blob = await exportPng(doc, engine.frame(doc, mediaFor, studio.get().renderStyle), dpi);
  return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(blob); });
}
function snapshot(limit: number) {
  if (!active()) return { open: false, message: '现在在组图首页，没有打开的图。用 figure_draw 的 new 新建一张。', presets: Object.keys(JOURNAL_SPECS) };
  const doc = docStore.doc, pm = parentMap(doc), ids = [...pm.keys()], spec = JOURNAL_SPECS[doc.journalPreset];
  return { open: true, documentId: doc.documentId, title: doc.title, preset: doc.journalPreset, width: doc.artboard.widthMm, height: doc.artboard.heightMm, background: doc.artboard.backgroundHex,
    minFont: spec.minFontPt, bodyFont: spec.bodyPt, revision: docStore.rev, palette: [...doc.theme.slots], selected: [...studio.get().selection],
    objects: ids.slice(0, limit).map(id => describe(doc, id, pm)), ...(ids.length > limit ? { more: ids.length - limit } : {}) };
}
export function inspect() { return snapshot(80); }
export async function read(input: { picture?: boolean }) {
  await hydrateWebCatalog();
  const page = snapshot(500);
  if ('message' in page) return page;
  return { ...page, message: '已读取画板“' + page.title + '”。', ...(input.picture === false ? {} : { picture: await portrait() }) };
}

export async function exportFile({format}: { format: 'svg' | 'png' }) {
  needDoc();
  const result = await exportFigure(format);
  if (result.status !== 'done') throw new Error(result.status === 'failed' ? result.message : '已取消导出。');
  return { message: '已导出 ' + format.toUpperCase() + '。', format };
}

// Same dependency cleanup as deleteSelection, but deferred until the whole batch validates.
function removals(doc: FigSmithDocV1, selected: Id[]) {
  const ids = new Set<Id>(), edits: Edit[] = [];
  function visit(id: Id) {
    if (ids.has(id)) return;
    if (!Object.hasOwn(doc.nodes, id)) throw new Error('没有对象 ' + id + '。');
    const node = doc.nodes[id];
    if (node.locked) throw new Error(id + ' 已锁定，没有改动。');
    ids.add(id);
    if (node.type === 'group') node.children.forEach(visit);
  }
  selected.forEach(visit);
  for (const n of Object.values(doc.nodes)) {
    if (n.type === 'connector' && (ids.has(n.from.nodeId) || ids.has(n.to.nodeId))) visit(n.id);
    if (n.type === 'scale_bar' && ids.has(n.panelId)) visit(n.id);
    if (n.type === 'parametric_membrane' && !ids.has(n.id) && n.docks.some(k => ids.has(k.iconId)))
      edits.push({ op: 'put', node: { ...n, docks: n.docks.filter(k => !ids.has(k.iconId)) } });
  }
  for (const nodeId of ids) edits.push({ op: 'remove', nodeId });
  return edits;
}

export async function draw(input: Drawing, cancelled?:()=>boolean) {
  if (!input.new) needDoc();
  if (!input.new && !input.page && !input.change?.length && !input.remove?.length && !input.add?.length) throw new Error('没有指定要画的内容。');
  const original = docStore.doc, {activeTabId,selection} = studio.get(), revision=docStore.rev;
  await hydrateWebCatalog();
  // Look everything up first, so a mistake leaves the figure as it was.
  for (const item of input.add ?? []) if (item.type === 'icon') {
    if (item.query && item.icon) throw new Error('图标请只给关键词或编号。');
    if (item.query) item.icon=searchIcons(item.query,{zeroOnly:false,limit:1})[0]?.icon.id;
    if (!item.icon || !iconById(item.icon)) throw new Error('没有匹配的图标，请换一个英文关键词或用 figure_icons 查编号。');
    const svg = await ensureIconSvg(item.icon);
    if (!svg) throw new Error('图标 ' + item.icon + ' 没能载入。');
    retainPlacedIconSvg(item.icon, svg);
  }
  if (cancelled?.()) throw new Error('已停止，画板未变。');
  if (original !== docStore.doc || revision!==docStore.rev || activeTabId!==studio.get().activeTabId ||
    !input.new && (!active() || selection!==studio.get().selection)) throw new Error('画板或选区已变化，请重新读取。');
  const edits: Edit[] = [], made: Id[] = [], changed: Id[] = [], keys = new Map<string, Id>();
  let base = original;
  if (input.new) {
    const p = input.new, name = p.preset ? preset(p.preset) : 'nature-2col', title = p.title || '未命名图';
    base = emptyDoc('figure-' + Date.now().toString(36), name, p.height ?? 120, title);
    if (p.width) base = applyEdits(base, board(base, { width: p.width }), creditFor);
  }
  let doc = base;
  const put = (more: Edit[]) => { edits.push(...more); doc = applyEdits(doc, more, creditFor); };
  const find = (ref: string) => { const id = keys.get(ref) ?? ref; if (!Object.hasOwn(doc.nodes, id)) throw new Error('没有对象 ' + ref + '。'); return id; };
  function resolve(ref:string) {
    if (ref==='@selected') {
      if (input.new || selection.length!==1) throw new Error('请在图上选中一个对象，或给出要改的完整文字。');
      return find(selection[0]);
    }
    if (ref==='@title' || ref.startsWith('@text:')) {
      const hits=Object.values(doc.nodes).filter(n=>n.type==='text' && (
        ref==='@title' ? n.name==='Title' : n.runs.map(run=>run.text).join('')===ref.slice(6)));
      if(hits.length!==1)throw new Error('没有找到唯一的目标文字。可以选中它再说怎么改。');
      return hits[0].id;
    }
    if (keys.has(ref)||Object.hasOwn(doc.nodes,ref)) return find(ref);
    const name=ref.replace(/^@name:/,'');
    const matches=Object.values(doc.nodes).filter(n=>ref==='@connector'?n.type==='connector':
      n.name===name||(!ref.startsWith('@name:')&&n.type==='text'&&n.runs.map(r=>r.text).join('')===ref));
    if(matches.length!==1)throw new Error('找不到唯一的对象 '+ref+'，请核对名称或选中它。');
    return matches[0].id;
  }
  // A labelled box is a native group. Connect to and move the box as a
  // whole even when the user identified it by the words inside it.
  function target(ref:string,whole=true){
    const id=resolve(ref), parent=parentMap(doc).get(id)?.parent;
    const group=parent&&doc.nodes[parent];
    if(whole&&group&&group.type==='group'&&!group.panel&&group.children.length===2&&
       group.children.some(k=>doc.nodes[k]?.type==='shape')&&group.children.some(k=>doc.nodes[k]?.type==='text'))return group.id;
    return id;
  }
  const sides = { left: 'west', right: 'east', top: 'north', bottom: 'south' };
  if (input.remove?.length) put(removals(doc, input.remove.map(ref=>target(ref,false))));
  if (input.page) {
    put(board(doc, input.page));
    if (input.page.title) put([{ op: 'title', title: input.page.title.slice(0, 200) }]);
  }

  for (const p of input.change ?? []) {
    const move=[p.x,p.y,p.dx,p.dy].some(v=>v!==undefined);
    if(p.x!==undefined&&p.dx!==undefined||p.y!==undefined&&p.dy!==undefined)throw Error('位移和绝对位置不能同时填写。');
    const id = target(p.id,move||!!(p.fill||p.stroke||p.w||p.h||p.corner)), node = doc.nodes[id];
    if(node.type==='connector'&&move)throw Error('请移动连线所连接的对象。');
    if(node.type!=='connector'&&[p.from,p.to,p.fromSide,p.toSide,p.kind,p.route,p.label,p.bend].some(v=>v!==undefined))throw Error('请选择连接线。');
    if (node.locked) throw new Error(p.id + ' 已锁定，没有改动。');
    const parts = node.type === 'group' && !node.panel ? node.children.map(c => doc.nodes[c]).filter(Boolean) : [];
    const shape = parts.find((n): n is ShapeNode => n.type === 'shape'), text = parts.find((n): n is TextNode => n.type === 'text');
    if (shape && parts.length <= 2) { // a shape with its label
      const { name, rotate, opacity, x: _x, y: _y, ...rest } = p, frame = dress(shape, rest);
      put([{ op: 'put', node: frame }, ...(text ? [{ op: 'put' as const, node: centre(dress(text, rest), frame) }] : []), { op: 'put', node: dress(node, { name, rotate, opacity }) }]);
    } else if(node.type==='connector'){
      const line=dress(node,p), pm=parentMap(doc);
      const a=p.from?target(p.from):line.from.nodeId,b=p.to?target(p.to):line.to.nodeId;
      if (a===b||[a,b].some(k=>doc.nodes[k]?.type==='connector'||pm.get(k)?.parent!==pm.get(id)?.parent))
        throw Error('连接线需要同一面板内两个不同的对象。');
      line.from={nodeId:a,port:p.fromSide?sides[p.fromSide]:line.from.port};
      line.to={nodeId:b,port:p.toSide?sides[p.toSide]:line.to.port};
      put([{op:'put',node:line}]);
    } else put([{ op: 'put', node: dress(node, p) }]);
    const now = doc.nodes[id];
    if (move && hasPose(now)) {
      // The same panel-relative coordinates apply to later edits.
      const b = transformBox(poseMatrix(now), localBox(doc, now));
      const turn = now.type === 'text' && now.align !== 'left' ? (now.align === 'center' ? b.w / 2 : b.w) : 0;
      put([{ op: 'put', node: { ...now, originMm: [mm3(now.originMm[0] + (p.x === undefined ? p.dx??0 : p.x - b.x - turn)), mm3(now.originMm[1] + (p.y === undefined ? p.dy??0 : p.y - b.y))] } as SceneNode }]);
    }
    changed.push(id);
  }

  let staticArrows=0;
  for (const p of input.add ?? []) {
    if(p.key&&!p.name)p.name=p.key;
    if (p.key && keys.has(p.key)) throw new Error('重复的 key ' + p.key + '。');
    const parent = p.in ? target(p.in,false) : null, holder = parent ? doc.nodes[parent] : null;
    if (holder?.locked) throw new Error(p.in + ' 已锁定，没有改动。');
    if (parent && holder?.type !== 'group') throw new Error(p.in + ' 不是面板，放不进去。');
    const at: Point = [mm3(p.x ?? 0), mm3(p.y ?? 0)], w = p.w, h = p.h;
    let node: SceneNode;
    if (p.type === 'arrow') {
      if (!p.from || !p.to) throw new Error('箭头需要 from 和 to，写对象的 key 或 id。');
      const a = target(p.from), b = target(p.to), pm = parentMap(doc), kind = p.kind ?? 'activation';
      if(a===b||[a,b].some(k=>doc.nodes[k].type==='connector'))throw Error('连线需要两个不同的图形。');
      const A = worldBounds(doc, a, pm)!, B = worldBounds(doc, b, pm)!, dx = B.x + B.w / 2 - A.x - A.w / 2, dy = B.y + B.h / 2 - A.y - A.h / 2;
      const flat = Math.max(B.x - A.x - A.w, A.x - B.x - B.w) >= Math.max(B.y - A.y - A.h, A.y - B.y - B.h);
      // Rust's native reviewer and portable file format require full port
      // names. The browser renderer accepts these as well as N/E/S/W.
      const [s, t] = flat ? (dx > 0 ? ['east', 'west'] : ['west', 'east']) : (dy > 0 ? ['south', 'north'] : ['north', 'south']);
      const from = p.fromSide ? sides[p.fromSide] : s, to = p.toSide ? sides[p.toSide] : t;
      const P = portPoint(doc, a, from, pm), Q = portPoint(doc, b, to, pm);
      if (!P || !Q) throw new Error('这两个对象之间连不上。');
      if (pm.get(a)?.parent === pm.get(b)?.parent) {
        node = dress(makeConnector(doc, { nodeId: a, port: from }, { nodeId: b, port: to }, kind, p.route ?? 'straight', { bendMm: p.bend, badge: p.label }), p);
        put(insertEdits(doc, node, pm.get(a)?.parent ?? null));
      } else { // FigSmith ties a connector to one panel, so across panels it becomes a line with an arrowhead
        staticArrows++;
        node = dress(makeVectorPath(doc, [0, 0], [{ x: P[0], y: P[1] }, { x: Q[0], y: Q[1] }], { stroke: 'stroke', strokePt: 0.65, markerEnd: kind === 'inhibition' ? 'tbar' : 'arrow' }), p);
        put(insertEdits(doc, node, null));
      }
    } else {
      if (p.type === 'panel') {
        if (parent) throw new Error('面板不能放进另一个面板。');
        const upper = JOURNAL_SPECS[doc.journalPreset].labelCase === 'upper', n = Object.values(doc.nodes).filter(x => x.type === 'group' && x.panel).length;
        node = makePanel(doc, at, w ?? 60, h ?? 45, p.letter ?? String.fromCharCode((upper ? 65 : 97) + n % 26));
      } else if (p.type === 'text') {
        if (!p.text) throw new Error('文字需要 text。');
        const t = makeText(doc, at, p.text, p.size, p.align);
        node = { ...t, originMm: [at[0], mm3(at[1] + t.fontPt * EM * 0.8)] };
      } else if (SHAPES.includes(p.type)) node = makeShape(doc, at, p.type as ShapeNode['kind'], w ?? 20, h ?? (p.type === 'line' ? 0 : 12), { sides: p.sides });
      else if (p.type === 'path') {
        if (!p.points || p.points.length < 2) throw new Error('路径至少需要两个 points。');
        node = makeVectorPath(doc, at, p.points.map(([x, y]) => ({ x, y })), { closed: p.closed, strokePt: 0.75, markerStart: p.arrowStart ? 'arrow' : 'none', markerEnd: p.arrowEnd ? 'arrow' : 'none' });
      } else if (p.type === 'icon') node = makeIcon(doc, iconById(p.icon!)!, at, w ?? 16);
      else if (p.type === 'membrane') node = { ...makeMembrane(doc, at, w ?? 80, h ?? 0) };
      else if (p.type === 'dna') node = makeDna(doc, at, w ?? 50);
      else if (p.type === 'plate') {
        if (p.wells !== undefined && ![6, 12, 24, 48, 96, 384].includes(p.wells)) throw new Error('孔板可选 6、12、24、48、96、384 孔。');
        node = makePlate(doc, at, (p.wells ?? 96) as PlateFormat, w ?? 42);
      } else if (LABWARE.includes(p.type)) {
        const lab = makeLabware(doc, at, p.type as LabwareKind);
        node = { ...lab, fraction: Math.min(1, Math.max(0, p.level ?? lab.fraction)), ...(p.fill ? { liquid: solid(p.fill) } : {}) };
      } else throw new Error('不能画 ' + p.type + '。');
      if (p.text && node.type === 'shape') {
        const { name, rotate, opacity, ...rest } = p, frame = { ...dress(node, rest), originMm: [0, 0] as Point };
        let work = applyEdits(doc, [{ op: 'put', node: frame }], creditFor);
        const words = centre(dress(makeText(work, [0, 0], p.text, p.size), rest), frame);
        work = { ...work, nodes: { ...work.nodes, [words.id]: words } };
        const id = uniqueId(work, 'group');
        const group: GroupNode = { id, name: name ?? id, visible: true, locked: false, opacity: opacity ?? 1, creditIds: [], originMm: at, rotationDeg: rotate ?? 0, scale: 1, type: 'group', children: [frame.id, words.id], panel: null };
        put([{ op: 'put', node: frame }, { op: 'put', node: words }, ...insertEdits({ ...work, nodes: { ...work.nodes, [id]: group } }, group, parent)]);
        made.push(frame.id, words.id);
        node = group;
      } else {
        node = dress(node, p.type === 'plate' || LABWARE.includes(p.type) ? { name: p.name, rotate: p.rotate, opacity: p.opacity, w, h } : p);
        put(insertEdits(doc, node, parent));
      }
    }
    if (p.key) keys.set(p.key, node.id);
    made.push(node.id);
  }

  if (input.new) {
    validateDoc(doc);
    openDocInNewTab(base, { fileName: doc.title + '.figsmith', saveState: 'new', mode: 'plate' });
  }
  if (edits.length) {
    const result = docStore.commit(edits, 'MCP 绘图');
    if (!result.ok) throw new Error('FigSmith 没有接受这次绘图：' + result.error + ' ' + result.pointer);
  }
  if (!input.new && selection.some(id=>!Object.hasOwn(docStore.doc.nodes,id))) {
    studio.set({selection:selection.filter(id=>Object.hasOwn(docStore.doc.nodes,id))});
  }
  const now = docStore.doc, pm = parentMap(now), touched = [...new Set([...made, ...changed])].filter(id => now.nodes[id]);
  const affected = new Set(touched);
  for (const id of affected) {
    const node = now.nodes[id];
    if (node.type === 'group') node.children.forEach(child => affected.add(child));
  }
  return { message: '画好 ' + (input.add?.length ?? 0) + ' 个，改 ' + changed.length + ' 个，删 ' + (input.remove?.length ?? 0) + ' 个。'+(staticArrows?'其中 '+staticArrows+' 根跨面板箭头为静态路径，移动图形时不会跟随。':''), title: now.title, width: now.artboard.widthMm, height: now.artboard.heightMm,
    keys: Object.fromEntries(keys), objects: touched.map(id => describe(now, id, pm)), problems: problems(now, input.page ? [...pm.keys()] : [...affected]), picture: await portrait() };
}

export async function icons(input: { query: string; limit?: number }) {
  await hydrateWebCatalog();
  const hits = searchIcons(input.query, { zeroOnly: false, limit: Math.min(40, input.limit ?? 16) }).map(h => h.icon);
  const size = 150, cols = 6, sheet = document.createElement('canvas'), ctx = sheet.getContext('2d')!;
  sheet.width = cols * size; sheet.height = Math.max(1, Math.ceil(hits.length / cols)) * (size + 20);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sheet.width, sheet.height); ctx.fillStyle = '#333'; ctx.font = '12px sans-serif';
  await Promise.all(hits.map(async (icon, i) => {
    const svg = await ensureIconSvg(icon.id).catch(() => null), x = i % cols * size, y = Math.floor(i / cols) * (size + 20);
    ctx.fillText(String(i + 1), x + 6, y + 16);
    if (!svg) return;
    const img = new Image(), [w, h] = icon.viewBox, k = (size - 24) / Math.max(w, h);
    await new Promise<void>(done => { img.onload = img.onerror = () => done(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    if (img.width || img.height) ctx.drawImage(img, x + (size - w * k) / 2, y + 14 + (size - h * k) / 2, w * k, h * k);
  }));
  return { icons: hits.map((icon, i) => ({ no: i + 1, icon: icon.id, title: icon.title, license: icon.spdx, ratio: Math.round(icon.viewBox[0] / icon.viewBox[1] * 100) / 100 })),
    ...(hits.length ? { message: '找到 ' + hits.length + ' 个图标。', picture: sheet.toDataURL('image/png') } : { message: '没有找到。素材名是英文，请换英文词再查。' }) };
}

const CHARTS: Record<string, PlotChartType> = { bar: 'bar_sd', line: 'line_dose', heatmap: 'heatmap', scatter: 'scatter_volcano' };
export async function plot(input: { table: string; name?: string; chart?: string; x?: number; y?: number; w?: number }) {
  const kind = CHARTS[input.chart ?? 'bar'];
  if (!kind) throw new Error('组图里可画 ' + Object.keys(CHARTS).join('、') + '。');
  const table = parseTabularData(input.table, { format: 'auto' });
  if (!table.rowCount || table.columns.filter(c => c.kind === 'numeric').length < (kind === 'scatter_volcano' ? 2 : 1)) throw new Error('没有足够的数值列，没有画图。');
  const before = new Set(active() ? Object.keys(docStore.doc.nodes) : []);
  if (!importTabularAsEditablePlot(input.table, (input.name || '数据') + '.csv', kind)) throw new Error('这张表画不成图。');
  const doc = docStore.doc, root = doc.layers.flatMap(l => l.roots).concat(Object.values(doc.nodes).flatMap(n => n.type === 'group' && n.panel ? n.children : []))
    .map(id => doc.nodes[id]).find((n): n is GroupNode => n?.type === 'group' && !before.has(n.id));
  if (!root) throw new Error('没有找到画好的图。');
  if (input.x !== undefined || input.y !== undefined || input.w) {
    const b = worldBounds(doc, root.id)!;
    const scaled = { ...root, scale: Number((input.w ? root.scale * input.w / b.w : root.scale).toFixed(6)) };
    const c = worldBounds(applyEdits(doc, [{ op: 'put', node: scaled }], creditFor), root.id)!;
    const originMm: Point = [mm3(root.originMm[0] + (input.x ?? b.x) - c.x), mm3(root.originMm[1] + (input.y ?? b.y) - c.y)];
    const result = docStore.commit([{ op: 'put', node: { ...scaled, originMm } }], '放置图表');
    if (!result.ok) throw new Error('图已画好，但没能放到指定位置。' + result.error);
  }
  studio.set({ selection: [] });
  return { message: '已把 ' + table.rowCount + ' 行数据画成可编辑图表。', columns: table.headers, objects: [describe(docStore.doc, root.id)], problems: problems(docStore.doc, [root.id]), picture: await portrait() };
}
