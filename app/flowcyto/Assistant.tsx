// Connects FlowCyto to the shared assistant panel. Every number comes from FlowCyto's own engine.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GateEvaluationResult, GateNode } from '@flowcyto/cyto-core';
import { Icon, num, pct, save } from '@flowcyto/web/components/UI';
import { run as compute } from '@flowcyto/web/store/compute';
import { fixtures } from '@flowcyto/web/store/model';
import { buildSigCurveHandoff, sendHandoffToSigCurve, stableHandoffId } from '@flowcyto/web/store/sigcurveHandoff';
import { getState } from '@flowcyto/web/store/windowManager';
import { useStudio } from '@flowcyto/web/store/workspaceStore';
import { findHost, readColors, wasOpen, rememberOpen, type Fact, type Option, type Question, type Reply, type ToolState } from '../shared/bridge';
import { commandById, findCommands, listCommands, reportOf } from '../shared/commands';
import { zhTerm } from './terms';
import { useMarker } from './commands';
import { flowOperations } from './operations';

const PANELS = [{ id: 'agent', label: '接入外部 AI' }, { id: 'console', label: '控制台' }];
const demos = (Object.keys(fixtures) as (keyof typeof fixtures)[]).map(key => ({
  key, id:'demo:'+key, label:'打开示例 · '+fixtures[key],
}));
// FlowCyto has no accent colour: its main buttons are ink on paper.
const COLORS = { accent: 'ink', error: 'danger' };
const host = findHost();

let shown = wasOpen();
const watching = new Set<() => void>();
const setOpen = (open: boolean) => { shown = open; rememberOpen(open); watching.forEach((f) => f()); };
const useOpen = () => useSyncExternalStore((f) => { watching.add(f); return () => watching.delete(f); }, () => shown);

/** Takes the place of FlowCyto's "Connect AI" button, which is still used when there is no frame. */
export function AssistantButton({ children }: { children: ReactNode }) {
  const open = useOpen();
  if (!host) return children;
  return <button type="button" className="headerAiBtn" aria-pressed={open} title="助手（⇧⌘A）" onClick={() => setOpen(!open)}>
    <Icon name="ai" size={14} />
    <span>助手</span>
  </button>;
}

type Studio = ReturnType<typeof useStudio> & { evaluating?: boolean };

function workflows(s:Studio,marker:ReturnType<typeof useMarker>) {
  const {data,gates,study,view,sample,exclude,root}=s;
  const channel=data.channels.find(c=>c.name===(marker?.channel ?? view.x))?.name ?? data.channels[0]?.name;
  if (!channel || !s.ev || s.busy || s.evaluating) return [];
  const actions=[];
  if (marker) {
    for (const c of data.channels.slice(0,100)) actions.push({id:'stats-channel-'+c.index,
      label:'将统计表的测量通道切换到 '+c.name,run:()=>{
        marker.select(c.name);
        return '已选择统计通道 '+c.name+'。';
      }});
  }
  if (gates.length) {
    const stats=()=>compute('stats',data,gates,channel,root,study.workspace.transforms);
    actions.push({id:'population-stats',label:'计算各门的事件数、比例和通道统计',note:channel,run:async()=>{
      s.setTab('stats');
      const {rows}=await stats();
      const details=rows.map(row=>{
        const mean=row.channels[channel]?.mean;
        return row.gateName+'：'+num(row.count)+' 个，占全部 '+num(row.pctTotal,2)+'%'+(Number.isFinite(mean) ? '，均值 '+num(mean,2) : '');
      });
      return sample.name+' · '+channel+'\n'+details.join('\n');
    }});
    actions.push({id:'populations-csv',label:'导出群体统计 CSV',note:channel,run:async()=>{
      const {rows}=await stats();
      const output=await compute('csv',data,rows,channel,sample.name);
      const saved=await save('populations.csv',output,'text/csv');
      return saved.status==='cancelled' ? '已取消。' : '已请求导出 '+rows.length+' 行群体统计。';
    }});
  }
  actions.push({id:'plot-pair',label:'用当前群体生成密度图和直方图双联图',
    note:channel+(study.layout?'，替换当前组图布局':''),run:()=>{
      s.setLayout({
        marker:channel,view:{...view,type:'density'},dark:false,overlay:false,
        panels:[false,true].map(histogram=>({sample:s.index,gateId:s.gateId,title:'',histogram})),
      });
      s.setTab('layout');
      return '已生成双联图布局。';
    }});
  const layout=study.layout;
  if (layout?.panels.length) {
    for (const fmt of ['svg','pdf'] as const) {
      actions.push({id:'figure-'+fmt,label:'导出流式组图为 '+fmt.toUpperCase(),note:'180 mm，'+layout.panels.length+' 个面板',run:async()=>{
        const {file}=await compute('figure',study.samples,layout,exclude,fmt,
          {widthMm:180,colormap:s.lut,cols:layout.panels.length===1 ? 1 : 2});
        if (!file) throw new Error('组图未生成。');
        const saved=await save('figure.'+fmt,file,fmt==='svg'?'image/svg+xml':'application/pdf');
        return saved.status==='cancelled' ? '已取消。' : '已请求导出流式组图。';
      }});
    }
  }
  return actions;
}
const share = (ev: GateEvaluationResult | undefined, gate: GateNode | undefined): Partial<Option> => {
  const n = ev?.counts.get(gate?.id ?? 'root');
  if (!ev || n === undefined) return {};
  return gate ? { value: pct(n, ev.counts.get(gate.parentId ?? 'root') ?? 0), left: `${gate.name} 占父群`, right: `${num(n)} 个` } : { value: num(n), left: '参与分析的事件' };
};

function describe(s: Studio, gate = s.gate): string {
  if (s.busy || s.evaluating || !s.ev) return '当前样本还没有计算结果。';
  if (!gate) return `现在看的是全部 ${num(s.count())} 个事件，${s.gates.length ? `下面有 ${s.gates.length} 个门` : '还没有设门'}。`;
  const parent = s.gates.find((g) => g.id === gate.parentId), n = s.count(gate.id);
  return `${gate.name} 有 ${num(n)} 个事件，占父群（${parent?.name ?? '全部事件'}）的 ${pct(n, s.count(gate.parentId))}${parent ? `，占全部的 ${pct(n, s.count())}` : ''}。`;
}

function signal(s: Studio): Fact {
  if (s.study.model) return { text: '光谱拆分', note: s.study.model.method.toUpperCase() };
  if (s.study.comp && s.data !== s.sample.raw) return { text: '补偿', note: '已做' };
  if (s.data.modality === 'cytof') return { text: '补偿', note: '质谱数据不需要' };
  if (s.disabledComp) return { text: '补偿', note: '已关掉', warn: true };
  return s.sample.raw.spillover ? { text: '补偿', note: '有矩阵，还没用', warn: true } : { text: '补偿', note: '没有矩阵' };
}

async function sendToStatistics(s: Studio) {
  const { study, data, view, exclude, sample } = s, bio = study.samples.filter((x) => x.role === 'sample').map((x) => x.eventKey ?? x.raw.sampleName);
  const metricChannel = data.channels.some((c) => c.name === view.x) ? view.x : data.channels[0].name;
  const groupTable = await compute('groupStats', study.samples, metricChannel, exclude);
  await sendHandoffToSigCurve(buildSigCurveHandoff({
    // The same id as the button on the statistics tab, so sending again updates the same tables.
    handoffId: stableHandoffId(study.workspace.id, study.fixture, bio.length ? bio : [sample.eventKey ?? sample.raw.sampleName]),
    studyTitle: study.workspace.name || (study.fixture === 'local' ? 'FlowCyto Study' : study.fixture), metricChannel, groupTable,
  }));
  return groupTable.rows.length;
}

const plain = (name: string) => name.toLowerCase().replace(/\s+/g, '');
/** Populations named in a sentence: exactly, or by the part someone would type ("CD4"). */
function named(gates: readonly GateNode[], text: string): GateNode[] {
  const said = plain(text), whole = gates.filter((g) => said.includes(plain(g.name))).sort((a, b) => b.name.length - a.name.length);
  if (whole.length) return whole.filter((g) => g.name === whole[0].name);
  const word = (text.match(/[A-Za-z][\w+./-]*(?: [\w+./-]+)*/g) ?? []).sort((a, b) => b.length - a.length)[0];
  return word && word.length > 1 ? gates.filter((g) => plain(g.name).includes(plain(word))) : [];
}

export function SharedAssistant() {
  const s:Studio = useStudio(), open = useOpen();
  const control=useMarker(), marker=s.tab==='stats'?control:undefined;
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [other, setOther] = useState<{ key: unknown[]; ev: GateEvaluationResult } | null>(null);
  const { study, data, gates, gate, qc, exclude } = s, doc = getState().documentId, transforms = study.workspace.transforms;

  // What the same population would be with the flagged events the other way round.
  const flagged = data.eventCount - qc.goodEvents, asksQc = flagged > 0 && qc.flaggedBinCount > 0 && !settled.has(`${doc}|qc`);
  const wanted = [open && asksQc, data, gates, exclude, qc.mask, transforms];
  useEffect(() => {
    if (!host || !wanted[0]) return;
    let live = true;
    const timer = setTimeout(() => compute('evaluate', data, gates, exclude ? undefined : qc.mask, transforms).then((ev) => { if (live) setOther({ key: wanted, ev }); }, () => {}), 250);
    return () => { live = false; clearTimeout(timer); };
  }, wanted);

  let question: Question | null = null;
  if (asksQc) {
    const now = share(s.ev, gate), then = share(other?.key.every((v, i) => v === wanted[i]) ? other.ev : undefined, gate);
    const why = [...new Set(qc.bins.filter((b) => b.flagged).flatMap((b) => b.reasons))].map(zhTerm).join('、');
    question = {
      id: `${doc}|qc`, title: `质控标出的 ${num(flagged)} 个事件要不要排除？`, why: `采集过程分成 ${qc.totalBins} 段，有 ${qc.flaggedBinCount} 段${why}，占全部事件的 ${pct(flagged, data.eventCount)}。`,
      options: [{ id: 'out', name: '排除', ...(exclude ? now : then), current: exclude }, { id: 'in', name: '保留', ...(exclude ? then : now), current: !exclude }],
      hint: '对所有样本生效',
    };
  } else if (!gates.length && !settled.has(`${doc}|gates`)) {
    question = { id: `${doc}|gates`, title: '还没有设门，怎么开始？', why: '自动设门会先列出建议和理由，你确认后才会加上。', options: [{ id: 'auto', name: '自动设门', current: true }, { id: 'self', name: '我自己画', current: false }], hint: '加上以后可以撤销' };
  }

  const facts: Fact[] = [
    { text: s.sample.name, note: `${num(data.eventCount)} 个事件` },
    { text: '质控', note: !flagged ? '没有问题' : exclude ? `已排除 ${num(flagged)} 个` : `标出 ${num(flagged)} 个`, warn: !exclude && !qc.passed },
    signal(s), { text: '门', note: `${gates.length} 个`, warn: !gates.length },
    { text: '当前坐标轴', note: s.view.x+' × '+s.view.y },
    { text: '当前视图', note: ({canvas:'画布',stats:'统计',layout:'组图',compensation:'补偿',highdim:'高维分析'})[s.tab] },
    { text: '当前群体', note: gate?.name ?? '全部事件' },
  ];
  if (!s.evaluating && s.ev && s.tab==='stats') {
    if (marker) facts.push({text:'统计通道',note:marker.channel});
    for (const g of gates.slice(0,12)) facts.push({text:g.name,note:num(s.count(g.id))+' 个事件'});
  }
  if (study.layout) facts.push({text:'组图',note:study.layout.panels.length+' 个面板'});
  const busy = s.busy || !!s.evaluating;
  const summary = [describe(s), ...(s.sample.role === 'sample' ? [] : [`这是${zhTerm(s.sample.role)}，不计入组间统计。`])];
  if (busy || !s.ev) question = null;

  const now = [study.samples, study.comp, study.layout, exclude, s.index, s.gateId, s.view, s.lut];
  const revision = useRef(0), seen = useRef(now);
  if (now.some((v, i) => v !== seen.current[i])) { seen.current = now; revision.current++; }
  // Whether flagged events count is not part of FlowCyto's own undo list.
  const answered = useRef<{ id: string; exclude: boolean; revision: number } | null>(null);
  const undoAnswer = answered.current?.revision === revision.current - 1 ? answered.current : null;

  const state: ToolState = {
    open: open && !s.zen, dark: !s.light, colors: {}, subject: study.fixture === 'local' ? s.savedLocation?.name ?? study.workspace.name : fixtures[study.fixture],
    facts, summary, question, canUndo: !!undoAnswer || s.history.past.length > 0, revision: revision.current, busy,
  };

  const live = { s, question, undoAnswer,marker };
  const latest = useRef(live); latest.current = live;
  useEffect(() => {
    if (!host) return;
    const choose = (id: string, option: string): string => {
      const { s } = latest.current;
      setSettled((prev) => new Set(prev).add(id));
      if (id.endsWith('|gates')) { if (option === 'auto') void s.propose(); return option === 'auto' ? '正在找建议，会在左边列出来' : '好，在左边的图上画'; }
      if (s.exclude !== (option === 'out')) { answered.current = { id, exclude: s.exclude, revision: revision.current }; s.setExclude(option === 'out'); }
      return option === 'out' ? '已排除标出的事件' : '标出的事件都保留';
    };
    const undo = () => {
      const { s, undoAnswer } = latest.current;
      if (!undoAnswer) return s.travel();
      s.setExclude(undoAnswer.exclude); answered.current = null;
      setSettled((prev) => new Set([...prev].filter((x) => x !== undoAnswer.id))); // and ask again
    };
    const look = (g: GateNode): Reply => { const { s } = latest.current; s.select(g.id); s.setTab('canvas'); return { text: describe(s, g) }; };
    const actions = () => {
      const { s } = latest.current;
      if (s.busy || s.evaluating) return [];
      return [
        ...workflows(s,latest.current.marker).map(({run,...item})=>item),
        ...s.gates.slice(0,160).map(g=>({id:'gate:'+g.id,label:'查看群体 · '+g.name})),
        ...(s.gates.length ? [{id:'send-sigcurve',label:'将群体统计送到统计'}] : []),
        ...demos.map(({id,label})=>({id,label,note:'切换工作区'})),
        ...listCommands(c=>!/Notion|AI |Bio\/Cyto|控制台|深色模式|浅色模式/.test(c.label)),
      ];
    };
    // Answer with what FlowCyto reported, not with what we hoped would happen.
    const run = async (id: string): Promise<Reply> => {
      const { s } = latest.current;
      const action=workflows(s,latest.current.marker).find(a=>a.id===id);
      if (action) return {text:await action.run()};
      const demo = demos.find(d => d.id===id);
      if (demo) {
        if ((s.dirty || s.study.fixture==='local') && !confirm('切换示例会替换当前工作区。请先保存项目。继续吗？')) return {text:'已取消。'};
        await s.load(demo.key);
        return {text:'已请求切换示例，请查看左侧工作区。'};
      }
      if (id==='send-sigcurve') {
        if (!s.gates.length) return { text: '还没有门，没有可以送去统计的群体。' };
        try { return { text: `已把 ${await sendToStatistics(s)} 个样本的占父群 % 和 MFI 送到“统计”。` }; } catch (e) { return { text: e instanceof Error ? e.message : String(e) }; }
      }
      const picked = latest.current.s.gates.find((g) => `gate:${g.id}` === id);
      if (picked) return look(picked);
      const c = commandById(id);
      if (!c) return { text: '这个功能现在用不了。' };
      const before = latest.current.s.dialog, notice = await reportOf(c.run, () => latest.current.s.busy), dialog = latest.current.s.dialog;
      return { text: notice ?? (dialog && dialog !== before ? `已打开“${c.label}”，在左边继续。` : `已执行“${c.label}”。`) };
    };
    const say = async (text: string): Promise<Reply> => {
      const { s, question, undoAnswer } = latest.current, about = /质控|标出|异常/.test(text) || !!question?.id.endsWith('|qc');
      if (/^(请|帮我)?撤销/.test(text)) { if (!undoAnswer && !s.history.past.length) return { text: '没有可以撤销的操作。' }; undo(); return { text: '已撤销上一步。' }; }
      if (about && /不要?排除|不去掉|恢复|保留|算进|算上/.test(text)) return { text: `${choose(`${getState().documentId}|qc`, 'in')}。` };
      if (about && /排除|去掉|剔除/.test(text)) return { text: `${choose(`${getState().documentId}|qc`, 'out')}。` };
      if (/(送|发|传|导)(去|到|给)?.{0,4}(统计|sigcurve)/i.test(text)) return run('send-sigcurve');
      if (/^(?:请|帮我|打开|加载|看看|试用|一个)*(?:示例|样例|演示)(?:数据|项目)?[。！]?$/.test(text)) {
        return {text:'想切换到哪个示例工作区？',choices:demos.map(({id,label})=>({id,label}))};
      }
      if (/补偿/.test(text) && /关|取消|不要|去掉|打开|开启|恢复|应用|加上/.test(text)) {
        const on = !/关|取消|不要|去掉/.test(text);
        if (!s.study.comp && !s.disabledComp) {
          if (!s.sample.raw.spillover) return { text: '这组数据没有补偿矩阵。' };
          s.setTab('compensation');
          return { text: '文件自带一个溢漏矩阵，还没有用上。已打开“补偿”，请先看一下再应用。' };
        }
        if (on === !!s.study.comp) return { text: on ? '已经在用补偿了。' : '补偿本来就是关着的。' };
        const notice = await reportOf(() => void s.toggleComp(), () => latest.current.s.busy);
        return { text: notice ?? (on ? '已打开补偿，结果已重算。' : '已关掉补偿，现在是原始信号。') };
      }
      const found = named(s.gates, text), counting = /多少|几个|占比|比例|百分/.test(text);
      if (counting && !s.gates.length) return { text: '还没有设门，算不出各个群体。可以说“自动设门”。' };
      if (counting && (found.length || /这个|当前|现在/.test(text))) return { text: (found.length ? found.slice(0, 6) : [s.gate]).map((g) => describe(s, g)).join('\n') };
      if (found.length === 1) return look(found[0]);
      if (found.length) return { text: '你要看的是哪一个？', choices: found.slice(0, 6).map((g) => ({ id: `gate:${g.id}`, label: g.name, note: s.gates.find((p) => p.id === g.parentId)?.name })) };
      const hits = findCommands(text);
      if (hits.length === 1 && hits[0].sure) return run(hits[0].command.id);
      if (hits.length) return { text: '你要的是哪一个？', choices: hits.map(({ command: c }) => ({ id: c.id, label: c.label, note: c.group })) };
      return { text: '可以说“打开样例”“自动设门”“CD4 占多少”或“送去统计”。' };
    };
    const detach = host.attach('flowcyto', {
      ...flowOperations(() => latest.current.s),
      panels: PANELS, choose, actions, run, undo, say, setOpen,
      setDark: (dark) => latest.current.s.setLight(!dark),
      // Added to the data already open here, so nothing unsaved gets replaced.
      take: async (files) => {
        const { s } = latest.current, before = s.study;
        await s.importFiles(files.map(({ name, bytes }) => ({ name, bytes })), undefined, before.fixture === 'local' ? 'append' : 'replace');
        for (let i = 0; i < 50 && latest.current.s.study === before; i++) await new Promise((go) => setTimeout(go, 100)); // until the page shows it
        const { study, data } = latest.current.s;
        return study === before ? '“流式”没有收到数据，请再试一次。' : `已把 ${num(data.eventCount)} 个细胞送到“流式”。`;
      },
      openNative: (panel) => { const { s } = latest.current; if (panel === 'console') s.setConsole(true); else s.setDialog('agent'); },
    });
    const toggle = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setOpen(!shown); } };
    window.addEventListener('keydown', toggle);
    return () => { detach(); window.removeEventListener('keydown', toggle); };
  }, []);

  useEffect(() => {
    const app = document.querySelector('.app');
    if (app) state.colors = readColors(app, COLORS);
    host?.update('flowcyto', state);
  });
  return null;
}
