// Connects Pixelogy to the shared assistant panel. Every number comes from Pixelogy's own engine.
import { cloneElement, useEffect, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { fcs } from '@pixelogy/web/components/Bridges';
import { preview, stainPlane } from '@pixelogy/web/components/Viewport';
import * as panels from '@pixelogy/web/components/Panels';
import { quantify } from '@pixelogy/web/lib/measure';
import { clamp, download, effectivePixelSize, modes, pct, type Stage } from '@pixelogy/web/lib/model';
import { buildQuantificationCsv } from '@pixelogy/web/lib/osi-handoff';
import { automaticColony, maskObjects, mergedMeasures, pairLabel } from '@pixelogy/web/lib/results';
import { resolveAssayForMode } from '@pixelogy/web/lib/v2-assays';
import type { Session, Studio as Native } from '@pixelogy/web/studio';
import { readColors, wasOpen, rememberOpen, type Fact, type Question, type Reply, type ToolState } from '../shared/bridge';
import { commandById, findCommands, listCommands, reportOf } from '../shared/commands';
import { usePaletteCommands } from './commands';
import { imageOperations } from './operations';
import { hasOriginal, host, sendToFlow, sendOriginal } from './handoff';
import { zhTerm } from './terms';

// Both are opened up in plugin.mjs.
type Studio = Native & { setLight(light: boolean): void };
const { paletteActions } = panels as unknown as { paletteActions(p: { u: Studio; v?: Session; status: string[] }): [string, string, () => void][] };

const PANELS = [{ id: 'Copilot', label: '原来的 Copilot（⌘J）' }, { id: 'AI Studio', label: '接入外部 AI' }] as const;
const COLORS = { elev: 'lift', ink: 'text', text: 'sub', mute: 'muted', edge: 'rim', 'hover-bg': 'hover', accent: 'primary', inverse: 'ink', error: 'red' };

const SAMPLES = ['Real sample', 'Phantom'];

let shown = wasOpen();
const watching = new Set<() => void>();
const setOpen = (open: boolean) => { shown = open; rememberOpen(open); watching.forEach((f) => f()); };
const useOpen = () => useSyncExternalStore((f) => { watching.add(f); return () => watching.delete(f); }, () => shown);

/** Turns Pixelogy's own Copilot button into the assistant's, when there is a frame around it. */
export function AssistantButton({ children }: { children: ReactElement<{ children: ReactNode; onClick(): void; title?: string }> }) {
  const open = useOpen();
  if (!host) return children;
  const [icon] = children.props.children as ReactNode[];
  return cloneElement(children, { onClick: () => setOpen(!open), title: '助手（⇧⌘A）', 'aria-pressed': open } as object, icon, '助手');
}

const num = (n: number) => n.toLocaleString('en-US');
const times = (n: number) => (Number.isFinite(n) ? `${n.toFixed(2)} 倍` : '算不出');
const lanesOf = (v: Session) => (v.d.mode === modes[0] ? v.wasmSnap?.blot?.lanes ?? [] : []);
const list = (lanes: number[]) => lanes.map((i) => i + 1).join('、');

/** Signal of every lane as a multiple of the reference lane, as in Pixelogy's own bar chart. */
function folds(v: Session, reference = v.s.reference) {
  const areas = v.wasmSnap?.integratedAreas ?? lanesOf(v).map((l) => l.total_integrated_area), ref = areas[clamp(reference, 0, areas.length - 1)] || 0;
  return areas.map((a) => (ref > 0 ? a / ref : NaN));
}
/** Excluding the reference lane moves the reference on, the same way Pixelogy does it. */
const nextReference = (v: Session, excluded: number[]) => (excluded.includes(v.s.reference) ? lanesOf(v).findIndex((_, i) => !excluded.includes(i)) : v.s.reference);
function widest(v: Session, excluded: number[]) {
  const reference = nextReference(v, excluded), kept = folds(v, reference).map((fold, i) => ({ fold, i })).filter((x) => !excluded.includes(x.i) && x.i !== reference && x.fold > 0 && Number.isFinite(x.fold));
  const far = kept.sort((a, b) => Math.abs(Math.log(b.fold || 1e-9)) - Math.abs(Math.log(a.fold || 1e-9)))[0];
  return { reference, far };
}

/** The lane to compare with when the reference has no signal: the strongest one that is not clipped. */
function strongest(v: Session, excluded: number[]): number | undefined {
  const areas = v.wasmSnap?.integratedAreas ?? lanesOf(v).map((l) => l.total_integrated_area), clipped = clippedLanes(v);
  return areas.map((area, i) => ({ area, i })).filter((x) => x.area > 0 && !excluded.includes(x.i) && !clipped.includes(x.i)).sort((a, b) => b.area - a.area)[0]?.i;
}

/** Lanes with pixels at the detector's limit: their signal is larger than what was recorded. */
const counted = new WeakMap<object, number[]>();
function clippedLanes(v: Session): number[] {
  const lanes = lanesOf(v), { width, height } = v.d, plane = v.d.planes[v.s.z][v.ch];
  if (!lanes.length || !measurable(v)) return [];
  const known = counted.get(lanes);
  if (known) return known;
  const found = lanes.flatMap(({ lane }, i) => {
    const half = lane.lane_width_px / 2;
    for (let y = 0; y < Math.min(height, lane.spine_x.length); y++) {
      for (let x = Math.max(0, Math.round(lane.spine_x[y] - half)); x < Math.min(width, lane.spine_x[y] + half); x++) if (plane[y * width + x] >= v.s.detector) return [i];
    }
    return [];
  });
  counted.set(lanes, found);
  return found;
}
/** Only a single slice of whole numbers has a detector limit to compare with. */
const measurable = (v: Session) => Number.isFinite(v.d.ceiling) && v.s.projection === 'Slice' && !(v.d.planes[v.s.z] ?? []).some((p) => p instanceof Float32Array);
const saturated = (v: Session) => measurable(v) && v.d.mode !== modes[3] ? v.wasmSnap?.saturation?.saturated_pixel_count : undefined;

function describe(v: Session): string[] {
  const { d, s, wasmSnap: snap } = v, mode = d.mode;
  if (!snap) return [];
  if (mode === modes[0] && snap.blot) {
    const lanes = snap.blot.lanes, bands = lanes.reduce((n, l) => n + l.peaks.length, 0), { reference, far } = widest(v, s.excluded);
    return [
      `认出 ${lanes.length} 条泳道、${bands} 个条带${s.excluded.length ? `，已排除第 ${list(s.excluded)} 条` : ''}。`,
      ...(far && lanes.length - s.excluded.length > 1 ? [`以第 ${reference + 1} 条泳道为参照，差别最大的是第 ${far.i + 1} 条，信号是它的 ${far.fold.toFixed(2)} 倍。`] : []),
      ...(!far && lanes.length - s.excluded.length > 1 && !(folds(v, reference)[reference] > 0) ? [`参照是第 ${reference + 1} 条泳道，它没有信号，所以算不出倍数。可以说“参照换成第 ${(strongest(v, s.excluded) ?? 1) + 1} 条”。`] : []),
    ];
  }
  if (mode === modes[1]) {
    const c = snap.colocalization, f = v.fluorescence;
    return [
      ...(c ? [`${pairLabel(d, s)}：Pearson r = ${c.pearson_r.toFixed(3)}${c.costes_status === 'ok' ? `，Manders tM1 = ${c.manders_tm1.toFixed(3)}，Costes p = ${c.costes_p_value.toFixed(3)}` : '，Costes 阈值算不出来'}。`] : []),
      ...(f ? [`认出 ${num(f.ids.size)} 个细胞${Number.isFinite(f.median) ? `，核质比的中位数是 ${f.median.toFixed(2)}` : ''}。`] : []),
      ...(snap.punctaCount !== undefined && s.puncta ? [`找到 ${num(snap.punctaCount)} 个亮点。`] : []),
    ];
  }
  if (mode === modes[2]) {
    const cells = snap.segmentation?.objectCount, g = v.gate, on = v.effectivePositive?.size ?? g?.positive.size ?? 0;
    return [
      ...(cells !== undefined ? [`分割出 ${num(cells)} 个细胞核。`] : []),
      ...(g?.valid ? [`${d.names[s.signal]} 阳性 ${num(on)} 个，占 ${((100 * on) / g.valid).toFixed(1)}%。`] : []),
    ];
  }
  if (mode === modes[3] && snap.histology) {
    const h = snap.histology.report;
    return [h.tissue_area_px ? `阳性面积占 ${h.positive_area_pct.toFixed(2)}%，${s.scoring === 'Nuclear' ? `${num(h.nuclei_count)} 个细胞核里 ${h.nuclear_positive_pct.toFixed(1)}% 阳性，H-score ${h.nuclear_h_score.toFixed(1)}` : `H-score ${h.pixel_h_score.toFixed(1)}`}，Allred ${h.allred_score} / 8。` : '没有找到组织区域。'];
  }
  if (mode === modes[4]) {
    if (s.spheroid && snap.spheroid) return [`球体的等效直径是 ${snap.spheroid.equiv_diameter_um.toFixed(1)} ${effectivePixelSize(d, s) ? 'µm' : 'px'}，圆度 ${snap.spheroid.circularity.toFixed(3)}。`];
    if (automaticColony(v) && snap.colony) {
      const wells = snap.colony.wells, accepted = v.colonies?.accepted.size;
      return [`${wells.length > 1 ? `${wells.length} 个孔里` : ''}数出 ${num(wells.reduce((n, w) => n + w.colony_count, 0))} 个集落${accepted !== undefined ? `，其中 ${num(accepted)} 个符合大小和圆度的要求` : ''}。`];
    }
  }
  const all = Object.entries(mergedMeasures(v, quantify(d, s, v.ch, v.scope))).filter(([, value]) => value !== 'N/A').slice(0, 3);
  return all.length ? [`${all.map(([name, value]) => `${zhTerm(name)} ${value}`).join('，')}。`] : [];
}

function facts(v: Session): Fact[] {
  const { d, s } = v, layers = d.planes.length, frames = d.timepoints?.length ?? 1, clipped = saturated(v), px = effectivePixelSize(d, s), assay = resolveAssayForMode(d.mode, s.subMode);
  const roi=s.rois[v.selected], lanes=lanesOf(v);
  return [
    { text: `${d.width} × ${d.height}`, note: [d.names.length > 1 && `${d.names.length} 个通道`, layers > 1 && `${layers} 层`, frames > 1 && `${frames} 帧`].filter(Boolean).join(' · ') || '单通道' },
    { text: '过曝', note: d.mode === modes[3] ? '明场图不用查' : !measurable(v) ? '这一视图查不了' : clipped == null ? '尚未测得' : clipped ? `${num(clipped)} 个像素` : '没有', warn: !!clipped },
    d.mode === modes[0] ? { text: '分子量标尺', note: d.ladder ? '已标定' : '没有标定', warn: !d.ladder } : { text: '比例尺', note: px ? `1 像素 = ${Number(px.toPrecision(3))} µm` : '没有标定', warn: !px },
    { text: '分析', note: String(zhTerm(assay?.shortLabel ?? d.mode)) },
    { text: '当前工具', note: String(zhTerm(v.tool))+' · '+String(zhTerm(v.tab)) },
    { text: '测量通道', note:(d.names[v.ch] ?? 'C'+(v.ch+1))+' · 第 '+(s.z+1)+' 层' },
    { text: '显示', note:s.channels.flatMap((c,i)=>c.visible?[d.names[i]]:[]).join('、')+' · '+s.projection },
    { text: '选区', note:s.rois.length+' 个'+(roi?'，当前 '+(roi.name||roi.kind+' '+(v.selected+1))+'，'+roi.w+' × '+roi.h+' px':'') },
    ...(lanes.length ? [{text:'参照泳道',note:'第 '+(s.reference+1)+' 条'}] : []),
    ...(v.u.quant && lanes[s.traceLane] ? [{text:'强度曲线',note:'第 '+(s.traceLane+1)+' 条泳道，'+lanes[s.traceLane].peaks.length+' 个条带'}] : []),
  ];
}

const settled = new Set<string>();
let pictures = 0;
const ids = new WeakMap<object, number>();
const idOf = (v: Session) => { if (!ids.has(v.source)) ids.set(v.source, ++pictures); return ids.get(v.source)!; };

function ask(v: Session): Question | null {
  const clipped = saturated(v), lanes = clippedLanes(v), id = idOf(v), { s } = v;
  if (!clipped) return null;
  if (lanes.length && lanes.length < lanesOf(v).length - 1 && !settled.has(`${id}|lanes`)) {
    const out = [...new Set([...s.excluded, ...lanes])].sort((a, b) => a - b), back = s.excluded.filter((i) => !lanes.includes(i)), gone = lanes.every((i) => s.excluded.includes(i));
    const option = (excluded: number[]) => { const { reference, far } = widest(v, excluded); return far ? { value: times(far.fold), left: `差别最大：第 ${far.i + 1} 条`, right: `参照：第 ${reference + 1} 条` } : {}; };
    return {
      id: `${id}|lanes`, title: `第 ${list(lanes)} 条泳道过曝，要不要排除？`, why: '到了相机上限的像素记不下真实的信号，测出来会偏小。',
      options: [{ id: 'out', name: '排除', ...option(out), current: gone }, { id: 'in', name: '保留', ...option(back), current: !gone }], hint: '可以撤销',
    };
  }
  if (!lanes.length && !settled.has(`${id}|hilo`)) return {
    id: `${id}|hilo`, title: `有 ${num(clipped)} 个过曝像素，要不要在图上标出来？`, why: `占这个通道的 ${pct(v.wasmSnap?.saturation?.saturated_fraction ?? 0)}。过曝的地方不能用来比较强弱。`,
    options: [{ id: 'show', name: '标出来', current: s.hilo }, { id: 'hide', name: '先不标', current: !s.hilo }], hint: '只改显示，不改数据',
  };
  return null;
}

async function sendCells(v: Session): Promise<string> {
  const { d, s } = v, px = effectivePixelSize(d, s), seg = v.wasmSnap?.segmentation;
  const cells = automaticColony(v) ? [] : seg ? maskObjects(seg.nucleiLabels, seg.width) : quantify(d, s, v.ch, v.scope).points ?? [];
  if (d.mode !== modes[2]) return '只有“空间免疫荧光”里分割出来的细胞可以送到“流式”。';
  if (!px) return '这张图还没有标定比例尺，细胞的位置和面积没有单位，先不能送。';
  if (!cells.length) return '还没有分割出细胞。';
  return sendToFlow('pixelogy.fcs', fcs(cells, px, d.sha256 ? { imageId: `source-${d.sha256.slice(0, 12)}`, imageSha256: d.sha256, widthUm: d.width * px, heightUm: d.height * px } : undefined));
}

// Pixelogy starts a new page for every image. What the assistant knows has to outlive that.
let now: { u: Studio; v?: Session; question: Question | null; busy: boolean };
let seen: unknown, revision = 0;

const choose = (id: string, option: string): string => {
  const { v, question } = now;
  settled.add(id);
  if (id === 'home') { if (option === 'open') now.u.open(); else now.u.loadSample(0); return option === 'open' ? '选一张图就会打开' : '正在打开样例'; }
  if (!v || question?.id !== id) return '图已经换了';
  if (id.endsWith('|hilo')) { if (v.s.hilo !== (option === 'show')) v.change({ hilo: option === 'show' }); return option === 'show' ? '过曝的像素已标在图上' : '没有标出过曝的像素'; }
  const lanes = clippedLanes(v), want = option === 'out' ? [...v.s.excluded, ...lanes] : v.s.excluded.filter((i) => !lanes.includes(i));
  if (new Set(want).size !== v.s.excluded.length) v.exclude(want);
  return option === 'out' ? `已排除第 ${list(lanes)} 条泳道` : `第 ${list(lanes)} 条泳道保留`;
};
const undo = () => { const { v } = now; if (v && v.index > 0) v.restore(v.index - 1); };

function measurements(u:Studio,v:Session) {
  const {s,d}=v, lanes=lanesOf(v);
  const quote=(i:number)=>'第 '+(i+1)+' 条泳道';
  const items:{id:string;label:string;run:()=>string|Promise<string>}[]=[
    {id:'quantify',label:'测量当前通道和选区的像素强度，显示定量图',run:()=>{
      const q=quantify(d,s,v.ch,v.scope), row=q.rows[v.selected];
      u.setQuant(true);
      const n=row?.n ?? q.summary.count, mean=row?.mean ?? q.summary.sum/n;
      return (row?.label ?? '当前层')+' · '+n+' 个像素，均值 '+(Number.isFinite(mean)?mean:'无法计算')+'。';
    }},
    {id:'quantification-csv',label:lanes.length?'导出所有泳道的原始条带定量 CSV（含排除项）':'导出当前定量结果 CSV',run:()=>{
      const {csv,fileName,rowCount}=buildQuantificationCsv(v);
      if (!rowCount) throw new Error('当前没有可导出的定量结果。');
      download(fileName,new Blob([csv],{type:'text/csv;charset=utf-8'}));
      return '已请求导出 '+rowCount+' 行定量结果。';
    }},
    {id:'annotated-png',label:'导出带选区和'+(effectivePixelSize(d,s)?'微米':'像素')+'比例尺的视图 PNG',run:async()=>{
      const {name,bytes}=await annotatedView(v);
      download(name,new Blob([bytes],{type:'image/png'}));
      return '已请求导出带标注的视图。';
    }},
  ];
  if (d.mode===modes[0]) items.push({id:'detect-lanes',label:'自动检测泳道和条带，更新泳道和条带选区',run:()=>{
    v.auto();
    return '已请求自动检测。请核对识别出的选区。';
  }});
  lanes.slice(0,80).forEach((lane,i)=>{
    const excluded=s.excluded.includes(i);
    if (!excluded && i!==s.reference) items.push({id:'reference-'+(i+1),label:'以'+quote(i)+'为参照，重算倍数',run:()=>{
      v.change({reference:i});
      return '已将参照改为'+quote(i)+'。';
    }});
    if (excluded || s.excluded.length<lanes.length-1) items.push({id:(excluded?'restore-':'exclude-')+(i+1),label:(excluded?'恢复':'排除')+quote(i),run:()=>{
      v.exclude(excluded?s.excluded.filter(n=>n!==i):[...s.excluded,i]);
      return '已'+(excluded?'恢复':'排除')+quote(i)+'。';
    }});
    items.push({id:'profile-'+(i+1),label:'绘制'+quote(i)+'的强度曲线',run:()=>{
      v.change({traceLane:i});
      u.setQuant(true);
      return quote(i)+'有 '+lane.peaks.length+' 个条带。';
    }});
  });
  if (d.names.length>1) d.names.slice(0,100).forEach((name,i)=>items.push({id:'channel-'+(i+1),label:'仅显示并测量通道 '+name,run:()=>{
    v.change({channels:s.channels.map((c,j)=>({...c,visible:i===j}))});
    v.setCh(i);
    return '已选中通道 '+name+'。';
  }}));
  if (d.planes.length>1) for (const [projection,label] of [['MIP','最大强度投影'],['Mean','平均投影'],['Slice','单层显示']] as const) {
    items.push({id:'project-'+projection,label,run:()=>{
      v.change({projection});
      return '已切换到'+label+'，定量仍使用原始层。';
    }});
  }
  return items;
}

function imageActions() {
  const { u, v } = now;
  if (!v) return [];
  const { d, s } = v;
  return [
    ...measurements(u,v),
    {id:'send-figsmith',label:'将视图和比例尺送到组图',run:()=>sendView(v)},
    {id:'send-sigcurve',label:'打开统计传送窗口',run:()=>{
      u.handoff(0);
      return '请在左侧填写重复编号，选好指标后发送。';
    }},
    ...(hasOriginal(v.source) ? [
      {id:'send-gelfigure',label:'将原图送到凝胶图',run:()=>sendOriginal(v.source,'gelfigure')},
      {id:'send-blotfigure',label:'将原图送到印迹图',run:()=>sendOriginal(v.source,'blotfigure')},
    ] : []),
    ...(d.mode===modes[2] && effectivePixelSize(d,s)
      ? [{id:'send-flowcyto',label:'将分割出的细胞送到流式',run:()=>sendCells(v)}] : []),
    {id:'zoom-in',label:'放大图像',run:()=>{v.camera.current('+');return '已调用放大。';}},
    {id:'zoom-out',label:'缩小图像',run:()=>{v.camera.current('-');return '已调用缩小。';}},
    ...(measurable(v) && d.mode!==modes[3] ? [{
      id:'toggle-hilo',label:s.hilo?'隐藏过曝标记':'标出过曝的像素',
      run:()=>{v.change({hilo:!s.hilo});return s.hilo?'已取消标记。':'已打开过曝标记。';},
    }] : []),
  ];
}
function actions() {
  const entries=listCommands(c=>!/AI Studio|Copilot|BioSuite|⌘ Z|切换主题/.test(c.id));
  return [
    ...imageActions().map(({id,label})=>({id,label})),
    ...entries.map(c=>({...c, label:SAMPLES.includes(c.note??'') ? '打开样例 · '+c.label : c.label, note:String(zhTerm(c.note??''))})),
  ];
}

const run = async (id: string): Promise<Reply> => {
  const image = imageActions().find(a=>a.id===id);
  if (image) return {text:await image.run()};
  const c = commandById(id);
  if (!c) return { text: '这个功能现在用不了。' };
  const before = now, notice = await reportOf(c.run, () => now.busy), { u, v } = now;
  if (notice) return { text: notice };
  if (u.data && u.data !== before.u.data) return { text: [`已打开“${zhTerm(u.data.name)}”。`, ...(v ? describe(v) : [])].join('\n') };
  if (u.panel && u.panel !== before.u.panel) return { text: `已打开“${zhTerm(u.panel)}”，在左边继续。` };
  if (v && v.s.subMode !== before.v?.s.subMode) return { text: `已换到“${zhTerm(resolveAssayForMode(v.d.mode, v.s.subMode).label)}”，参数在右侧的“分析”里。` };
  return { text: `已执行“${c.label}”。` };
};

const change = (v: Session, patch: Partial<Stage>, text: string): Reply => { v.change(patch); return { text }; };
const LANES = /第?\s*(\d+(?:\s*(?:、|,|，|和|到|-)\s*\d+)*)\s*(?:条|个|号|道|泳道)|\bL(\d+)/gi;
function lanesIn(text: string, count: number): number[] {
  const found = [...text.matchAll(LANES)].flatMap((m) => {
    const range = /^(\d+)\s*(?:到|-)\s*(\d+)$/.exec(m[1] ?? '');
    return range ? Array.from({ length: Math.max(0, +range[2] - +range[1] + 1) }, (_, i) => +range[1] + i) : (m[1] ?? m[2]).match(/\d+/g)!.map(Number);
  });
  return [...new Set(found)].map((n) => n - 1).filter((i) => i >= 0 && i < count);
}

async function sendView(v: Session) {
  if (!host) throw new Error('请在平台中打开。');
  const {d,s} = v;
  const scale = effectivePixelSize(d,s) ? '微米比例尺' : '像素比例尺（尚未标定物理尺寸）';
  if (!confirm('将按当前通道和投影渲染整张 PNG，带' + scale + '，放入“组图”画板。继续吗？')) return '已取消。';
  return host.give('figsmith', [await annotatedView(v)]);
}

async function annotatedView(v:Session) {
  const {d,s}=v;
  // Pixelogy's annotated renderer uses the selected planes, display settings and
  // physical calibration. Keep the current projection instead of forcing Slice.
  const size = Math.min(2048, Math.max(d.width, d.height)) + 36;
  const url = await preview(d, s, size, true, [], stainPlane(v));
  const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
  const name = d.name.replace(/\.[^.]+$/, '') + '-scalebar.png';
  return {name,bytes};
}

const say = async (text: string): Promise<Reply> => {
  const { u, v } = now;
  const target = /(?:送|发|传|导|交)(?:去|到|给)?.{0,5}?(凝胶图?|印迹图?|组图|gelfigure|blotfigure|figsmith)/i.exec(text)?.[1];
  if (target) {
    if (!v) return { text: '还没有打开图像。' };
    try {
      const reply = /组图|figsmith/i.test(target) ? await sendView(v)
        : await sendOriginal(v.source, /凝胶|gelfigure/i.test(target) ? 'gelfigure' : 'blotfigure');
      return { text:reply };
    } catch (e) { return { text:e instanceof Error ? e.message : String(e) }; }
  }
  if (/^(请|帮我)?撤销/.test(text)) { if (!v || v.index === 0) return { text: '没有可以撤销的操作。' }; undo(); return { text: '已撤销上一步。' }; }
  if (/(送|发|传|导)(去|到|给)?.{0,4}(流式|flowcyto)/i.test(text)) {
    if (!v) return { text: '还没有打开图像。' };
    try { return { text: await sendCells(v) }; } catch (e) { return { text: e instanceof Error ? e.message : String(e) }; }
  }
  if (/(送|发|传|导)(去|到|给)?.{0,4}(统计|sigcurve)/i.test(text)) {
    if (!v) return { text: '还没有打开图像。' };
    u.handoff(0);
    return { text: '一张图只能算一个生物学重复，所以要先由你填重复的编号。窗口已在左边打开，选好指标就能送。' };
  }
  if (v) {
    const lanes = lanesOf(v), said = lanesIn(text, lanes.length), { s, d } = v;
    if (lanes.length && said.length) {
      if (/参照|对照|基准/.test(text)) { if (s.excluded.includes(said[0])) return { text: `第 ${said[0] + 1} 条泳道已经排除了，不能当参照。` }; return change(v, { reference: said[0] }, `参照已换成第 ${said[0] + 1} 条泳道，倍数已重算。`); }
      if (/不要?排除|恢复|保留|加回/.test(text)) { v.exclude(s.excluded.filter((i) => !said.includes(i))); return { text: `第 ${list(said)} 条泳道已恢复。` }; }
      if (/排除|去掉|剔除|删/.test(text)) {
        const want = [...new Set([...s.excluded, ...said])];
        if (want.length >= lanes.length) return { text: '至少要留下一条泳道。' };
        v.exclude(want); return { text: `已排除第 ${list(said)} 条泳道。` };
      }
      return change(v, { traceLane: said[0] }, `第 ${said[0] + 1} 条泳道有 ${lanes[said[0]].peaks.length} 个条带，信号是参照（第 ${s.reference + 1} 条）的 ${times(folds(v)[said[0]])}。`);
    }
    if (/过曝|饱和/.test(text)) {
      if (d.mode === modes[3]) return { text: '明场图的白底本来就亮，不用查过曝。' };
      if (!measurable(v)) return { text: '投影和小数图没有相机上限，查不了过曝。换回单层再看。' };
      if (/标|显示|圈|高亮/.test(text)) { const on = !/不|取消|关|隐藏/.test(text); return change(v, { hilo: on }, on ? '过曝的像素已标在图上。' : '已取消标记。'); }
      const n = saturated(v), clipped = clippedLanes(v);
      if (n == null) return {text:'当前视图还没有过曝测量结果。'};
      return { text: n ? `有 ${num(n)} 个像素过曝，占这个通道的 ${pct(v.wasmSnap?.saturation?.saturated_fraction ?? 0)}${clipped.length ? `，在第 ${list(clipped)} 条泳道` : ''}。` : '这个通道没有过曝的像素。' };
    }
    const layer = /第\s*(\d+)\s*(层|张|帧)/.exec(text), projection = /最大(强度)?投影|MIP/i.test(text) ? 'MIP' : /平均投影/.test(text) ? 'Mean' : /单层/.test(text) ? 'Slice' : null;
    if (layer) {
      const n = +layer[1], time = layer[2] === '帧', all = time ? d.timepoints?.length ?? 1 : d.planes.length;
      if (n < 1 || n > all) return { text: `这张图一共 ${all} ${time ? '帧' : '层'}。` };
      return change(v, time ? { t: n - 1 } : { z: n - 1, projection: 'Slice' }, `已到第 ${n} ${time ? '帧' : '层'}。`);
    }
    if (projection) return d.planes.length > 1 ? change(v, { projection }, projection === 'Slice' ? '已回到单层。' : '已换成投影，测量还是用原来的单层数据。') : { text: '这张图只有一层，不用投影。' };
    const channel = d.names.findIndex((n) => text.toLowerCase().includes(n.toLowerCase()));
    if (d.names.length > 1 && /所有通道|全部通道/.test(text)) return change(v, { channels: s.channels.map((c) => ({ ...c, visible: true })) }, '所有通道都显示了。');
    if (d.names.length > 1 && channel >= 0 && /只看|单独|只显示|隐藏|关掉|显示|打开/.test(text)) {
      const only = /只看|单独|只显示/.test(text), on = !/隐藏|关掉/.test(text);
      v.change({ channels: s.channels.map((c, i) => (only ? { ...c, visible: i === channel } : i === channel ? { ...c, visible: on } : c)) }); v.setCh(channel);
      return { text: only ? `现在只看 ${d.names[channel]}。` : `${d.names[channel]} 已${on ? '显示' : '隐藏'}。` };
    }
    const zoom = /放大/.test(text) ? '+' : /缩小/.test(text) ? '-' : /适应|全图|整张/.test(text) ? 'fit' : null;
    if (zoom) { v.camera.current(zoom); return { text: zoom === 'fit' ? '已显示整张图。' : zoom === '+' ? '已放大。' : '已缩小。' }; }
    if (/多少|几个|几条|结果|怎么样|占比|比例/.test(text)) { const lines = describe(v); return { text: lines.length ? lines.join('\n') : now.busy ? '还在算，稍等一下再问。' : '这一项还没有算出结果。' }; }
  }
  if (/样例|示例|例子/.test(text)) {
    const wanted = text.replace(/样例|示例|例子|打开|看看|载入|换成?|一[个张下]|[请的个]/g, '').trim(), samples = paletteActions({ u, v, status: [] }).filter(([, group]) => SAMPLES.includes(group));
    const named = wanted.length > 1 ? samples.filter(([name]) => name.toLowerCase().includes(wanted.toLowerCase())) : [];
    if (named.length === 1) return run(`${named[0][1]}|${named[0][0]}`);
    return { text: '想看哪一个样例？', choices: (named.length ? named : samples).slice(0, 5).map(([label, group]) => ({ id: `${group}|${label}`, label, note: String(zhTerm(group)) })) };
  }
  if (!v && /泳道|条带|过曝|饱和|通道|选区|参照|第 *\d|多少|几个|测量|导出|放大|缩小|适应|排除|恢复|投影|拼图|送/.test(text)) return { text: '还没有打开图像。先拖进一张图，或者说“打开样例”。' };
  const hits = findCommands(text);
  if (hits.length === 1 && hits[0].sure) return run(hits[0].command.id);
  if (hits.length) return { text: '你要的是哪一个？', choices: hits.map(({ command: c }) => ({ id: c.id, label: c.label, note: String(zhTerm(c.group)) })) };
  return { text: `可以说${!v ? '' : v.d.mode === modes[0] ? '“排除第 3 条泳道”“过曝了多少”或' : '“标出过曝”“只看某个通道”或'}“打开样例”。` };
};

host?.attach('pixelogy', {
  ...imageOperations(()=>now,idOf,run),
  panels: [...PANELS], choose, actions, run, undo, say, setOpen,
  // An explicit platform choice uses the same preference as the native theme button.
  setDark: (dark) => { const { u } = now; if (u.light === dark) u.theme(); else if (u.autoTheme) u.toggleAutoTheme(false); },
  openNative: (panel) => now.u.setPanel(panel as (typeof PANELS)[number]['id']),
});

export function SharedAssistant({ u, v }: { u: Studio; v?: Session }) {
  const open = useOpen(), waiting = !!v && !v.wasmSnap;
  usePaletteCommands(paletteActions({ u, v, status: [] }));

  // An analysis that failed never gets a result, and Pixelogy says so itself.
  const [late, setLate] = useState(false);
  useEffect(() => { setLate(false); if (!waiting) return; const timer = setTimeout(() => setLate(true), 15000); return () => clearTimeout(timer); }, [waiting, v?.s]);

  const stage = v ? v.history[v.index] : null;
  if (stage !== seen) { seen = stage; revision++; }
  const busy = u.busy || (waiting && !late);
  const question = v ? ask(v) : settled.has('home') ? null : { id: 'home', title: '从哪里开始？', why: '图像只在这台电脑上处理。', options: [{ id: 'open', name: '打开我的图', current: true }, { id: 'sample', name: '先看一个样例', current: false }], hint: '也可以直接拖进来' };
  now = { u, v, question, busy };

  const summary = !v ? ['拖进一张图，或者从左边的样例开始。支持 TIFF、CZI、ND2、LIF、DICOM 等格式。']
    : waiting || u.busy ? ['当前视图还没有计算结果。'] : describe(v);
  useEffect(() => {
    const app = document.querySelector('.app');
    if (!host || !app) return;
    const state: ToolState = {
      open, dark: !u.light, ownLook: u.autoTheme, colors: { ...readColors(app, COLORS), 'font-sans': getComputedStyle(app).fontFamily },
      subject: v ? String(zhTerm(v.d.name)) : '还没有打开图像', facts: v ? facts(v) : [], question,
      summary,
      canUndo: !!v && v.index > 0, revision, busy,
    };
    host.update('pixelogy', state);
  });
  useEffect(() => {
    if (!host) return;
    const toggle = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setOpen(!shown); } };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);
  return null;
}
