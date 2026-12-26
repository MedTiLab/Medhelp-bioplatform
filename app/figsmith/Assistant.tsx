import { useEffect, useRef, useSyncExternalStore } from 'react';
import { docStore, studio } from '@figsmith/web/state/studio';
import { alignSelectionTo, importTabularAsEditablePlot } from '@figsmith/web/state/actions';
import { parseTabularData, type PlotChartType } from '@figsmith/web/interop/universalImport';
import { assets } from '@figsmith/web/bridge/assets';
import { engine, wasmRuntime } from '@figsmith/web/bridge/engine';
import { COMMANDS } from '@figsmith/web/ui/commands';
import type { ReportState } from '@figsmith/web/ui/ReviewerSheet';
import { connect } from '../shared/connect';
import {figureCopilot} from './nativeCopilot';
import { figureOperations } from './operations';
import { findHost, readColors, wasOpen, type Fact, type MadeFile } from '../shared/bridge';

// The native tabular importer builds editable groups, axes, points and error
// bars. The user supplies the data locally through the browser's file chooser.
async function plotTable(kind:PlotChartType) {
  const doc=docStore.doc, tab=studio.get().activeTabId;
  const input=document.createElement('input');
  input.type='file';
  input.accept='.csv,.tsv,.json';
  const file=await new Promise<File|undefined>(resolve=>{
    input.onchange=()=>resolve(input.files?.[0]);
    input.oncancel=()=>resolve(undefined);
    input.click();
  });
  if (!file) return '已取消。';
  const data=await file.text();
  const format=/\.tsv$/i.test(file.name)?'tsv':/\.json$/i.test(file.name)?'json':'auto';
  const table=parseTabularData(data,{format});
  if (!table.rowCount || table.columns.filter(c=>c.kind==='numeric').length < (kind==='scatter_volcano'?2:1)) {
    throw new Error('没有足够的数值列，未生成图表。');
  }
  if (docStore.doc!==doc || studio.get().activeTabId!==tab) throw new Error('当前画板已切换，请重新导入。');
  if (!importTabularAsEditablePlot(data,file.name,kind)) throw new Error('这张表无法生成图表。');
  return '已将“'+file.name+'”中的 '+table.rowCount+' 行数据绘成可编辑图表。';
}

const charts=([
  ['bar_sd','导入表格，绘制可编辑的均值和标准差柱状图'],
  ['line_dose','导入表格，绘制可编辑的剂量反应曲线'],
  ['heatmap','导入表格，绘制可编辑的热图'],
  ['scatter_volcano','导入表格，绘制可编辑的散点图或火山图'],
] as const).map(([kind,label])=>({id:'table-'+kind,label,note:'本机 CSV、TSV 或 JSON',run:()=>plotTable(kind)}));

async function checkFigure() {
  const doc=docStore.doc, rev=docStore.rev, target=studio.get().target;
  const report=await wasmRuntime.audit(doc,target).catch(()=>
    engine.audit(doc,rev,target,{hasMedia:src=>assets.has(src)}));
  if (doc!==docStore.doc || target!==studio.get().target) throw new Error('组图已变化，请重新检查。');
  const incomplete=report.checks.filter(c=>c.status==='incomplete').length;
  const errors=report.errors, warnings=report.warnings;
  const rules=[...new Set([...errors,...warnings].map(f=>f.rule))];
  return '投稿检查 · '+report.checks.length+' 项，'+errors.length+' 项错误，'+warnings.length+
    ' 项警告，'+incomplete+' 项未完成。'+(rules.length?'需核对 '+rules.join('、')+'。':'');
}

let link: ReturnType<typeof connect> | undefined;
const subscribe = (notify: () => void) => {
  window.addEventListener('resize', notify);
  window.addEventListener('storage', notify);
  const off = studio.subscribe(notify);
  return () => { off(); window.removeEventListener('resize', notify); window.removeEventListener('storage', notify); };
};
export const usePlatformOpen = () => useSyncExternalStore(subscribe, () => findHost() ? wasOpen() : studio.get().aiDrawerOpen);
export const togglePlatform = () => {
  if (findHost()) link?.toggle();
  else studio.set({ aiDrawerOpen: !studio.get().aiDrawerOpen });
};

type Place = (name: string, bytes: Uint8Array, svg: boolean) => Promise<string | undefined>;
async function take(files: MadeFile[], place: Place) {
  if (!files.length) throw new Error('没有收到图片。');
  const accepted: string[] = [];
  for (const { name, bytes } of files) {
    const svg = /\.svg$/i.test(name);
    const valid = svg ? /<svg\b/i.test(new TextDecoder().decode(bytes)) :
      /\.png$/i.test(name) && [137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v);
    const id = valid && await place(name, bytes, svg);
    if (!id || !docStore.doc.nodes[id] || studio.get().view !== 'studio') {
      const before = accepted.length ? '已放入 ' + accepted.join('、') + '。' : '';
      throw new Error(before + '组图未能放入 ' + name + '。请检查 SVG 或 PNG 文件。');
    }
    accepted.push(name);
  }
  return '已放入组图画板：' + accepted.join('、') + '。';
}

const actions = new Map([
  ['new-plate', /^(?:新建|创建)(?:一张)?(?:空白)?(?:画板|组图|论文图|图)$/],
  ['new-pathway', /^(?:新建|创建)(?:一张)?(?:空白)?示意图$/],
  ['toggle-grid', /^(?:切换|显示|隐藏|打开|关闭)?网格$/],
  ['toggle-rulers', /^(?:切换|显示|隐藏|打开|关闭)?标尺$/],
  ['fit', /^(?:适合窗口|缩放到画板|显示整个画板)$/],
  ['export-hub', /^(?:打开)?导出(?:面板|窗口)?$/],
  ['preflight', /^(?:打开)?(?:投稿检查|检查组图|检查这张图|检查图片)$/],
  ['add-rect', /^(?:添加|插入|画)(?:一个)?矩形$/],
  ['add-ellipse', /^(?:添加|插入|画)(?:一个)?椭圆$/],
  ['add-scalebar', /^(?:添加|插入)(?:一条)?比例尺$/],
  ['open-library', /^(?:打开)?(?:素材库|插图库|图标库)$/],
]);

function runCommand(id: string) {
  const command = COMMANDS.find(c => c.id === id);
  if (!command) return '没有找到这个命令。';
  const disabled = command.disabled?.();
  if (disabled) return disabled;
  const prior = studio.get().toast;
  command.run();
  const after = studio.get().toast;
  return after && after !== prior ? after.text : '已调用“' + command.title + '”。';
}

export function usePlatform(review: ReportState, place: Place) {
  const latest = useRef(review);
  const previous = useRef({ doc: docStore.doc, target: '', revision: 0 });
  latest.current = review;
  useEffect(() => {
    const read = () => {
      const s = studio.get(), doc = docStore.doc;
      // A different tab or selection can have the same title and count. Keep IDs local.
      const target = JSON.stringify([s.activeTabId, s.selection]);
      if (previous.current.doc !== doc || previous.current.target !== target) {
        previous.current = { doc, target, revision: previous.current.revision + 1 };
      }
      const colors = readColors(document.documentElement, {
        elev: 'lift', ink: 'primary', mute: 'muted', edge: 'rim', 'hover-bg': 'hover',
        inverse: 'ink', error: 'red', 'font-sans': 'ui',
      });
      const active = s.hasActiveDoc && s.view === 'studio';
      const tab = s.tabs.find(t => t.tabId === s.activeTabId);
      const facts: Fact[] = [], summary: string[] = [];
      const { report, checking, auditError } = latest.current;
      const busy=active && (checking || report.documentId !== doc.documentId || report.rev !== docStore.rev);
      if (active) {
        facts.push({ text: `${doc.artboard.widthMm} × ${doc.artboard.heightMm} mm`, note: doc.journalPreset },
          { text: `${doc.layers.length} 个图层`, note: `已选 ${s.selection.length} 个对象` },
          { text: '画板内容', note: Object.keys(doc.nodes).length+' 个对象，'+doc.layers.slice(0,8).map(l=>l.name).join('、') },
          { text: '当前模式', note: ({plate:'论文组图',pathway:'示意图',workflow:'图形摘要'})[s.mode]+' · '+s.tool },
          { text: '导出目标', note: s.target.format.toUpperCase()+(s.target.dpi?' · '+s.target.dpi+' DPI':'') },
          { text: '网格', note: s.showGrid ? '已显示' : '已隐藏' });
        if (s.selection.length) facts.push({text:'当前选中',note:s.selection.slice(0,8).map(id=>{
          const n=doc.nodes[id];
          if (!n) return '';
          const detail=n.type==='text'?n.runs.map(r=>r.text).join(''):n.type==='group'?n.children.length+' 个子对象':n.type;
          return n.name+'（'+detail+'）';
        }).join('、').slice(0,600)});
        if (busy) summary.push('正在检查投稿要求。');
        else {
          if (auditError) facts.push({text: '当前使用浏览器备用检查', warn: true});
          const incomplete = report.checks.filter(c => c.status === 'incomplete').length;
          const problems = report.errors.concat(report.warnings);
          facts.push({ text: report.score === null ? '投稿检查' : `投稿检查 ${report.score} 分`,
            note: `${report.errors.length} 项错误，${report.warnings.length} 项警告`, warn: problems.length > 0 || incomplete > 0 });
          if (problems.length) summary.push('请在投稿检查中查看 ' + [...new Set(problems.map(f => f.rule))].join('、') + '。');
          if (incomplete) summary.push(`还有 ${incomplete} 项检查未完成。`);
          if (report.status === 'pass') summary.push('当前导出设置通过了投稿检查。');
        }
      } else summary.push('可以新建组图、打开素材库或导入文件。');
      return { subject: active ? tab?.fileName ?? doc.title : '组图首页', facts, summary, busy, revision: previous.current.revision, colors,
        nativePanelOpen:s.aiDrawerOpen, canUndo: active && docStore.canUndo, dark: s.chrome === 'dark' };
    };
    const current = connect({
      id: 'figsmith', read, copilot:figureCopilot,
      commands() {
        const s = studio.get(), active = s.hasActiveDoc && s.view === 'studio';
        const native=COMMANDS.map(c => ({
          id:c.id, label:c.title, keywords:c.group,
          agent:(active || /^(?:new-|showcase-|open$|open-library$|import-svg$|generate-plate$|palette$|shortcuts$)/.test(c.id))
            && !/^(?:delete|undo|personal-ai|check-updates|biosuite|chrome|refresh)$/.test(c.id)
            && !c.disabled?.(),
          run:()=>runCommand(c.id)
        }));
        if (!active) return [...charts,...native];
        const selected=docStore.doc.nodes[s.selection[0]];
        const canAlign=s.selection.length===1 && selected && 'originMm' in selected && !selected.locked;
        const roots=docStore.doc.layers.filter(l=>l.visible && !l.locked)
          .flatMap(l=>l.roots).map(id=>docStore.doc.nodes[id]).filter(n=>n?.visible && !n.locked);
        return [
          ...charts,
          {id:'audit-figure',label:'运行当前组图的投稿检查并汇总问题',run:checkFigure},
          ...(canAlign?([
            ['center-x','将选中对象在画板内水平居中'],['center-y','将选中对象在画板内垂直居中'],
          ] as const).map(([axis,label])=>({id:'artboard-'+axis,label,run:()=>
            alignSelectionTo(axis,'artboard')?'已按画板对齐。':'当前对象无法对齐。'})):[]),
          ...roots.slice(0,80).map((node,index)=>({id:'select-object-'+(index+1),
            label:'选中第 '+(index+1)+' 个对象 · '+node.name.slice(0,100),run:()=>{
              studio.set({selection:[node.id]});
              return '已选中“'+node.name+'”。';
            }})),
          {id:'show-grid',label:'显示网格',run:()=>studio.get().showGrid ? '网格已显示。' : runCommand('toggle-grid')},
          {id:'hide-grid',label:'隐藏网格',run:()=>studio.get().showGrid ? runCommand('toggle-grid') : '网格已隐藏。'},
          ...native,
        ];
      },
      undo: () => { docStore.undo(); },
      setDark: dark => studio.set({ chrome: dark ? 'dark' : 'light' }),
      take: files => take(files, place), ...figureOperations,
      panels: [{ id: 'copilot', label: 'FigSmith Copilot', open: () => studio.set({ aiDrawerOpen: true }) }],
      say(text) {
        const ask = text.trim().replace(/^(?:请帮我|请|帮我)/, '').replace(/[。！?？]$/, '');
        if (/^(?:画板多大|画板尺寸|有几层|选中了多少个对象|检查结果|有哪些问题)$/.test(ask)) {
          const { facts, summary } = read();
          return { text: [...facts.map(f => [f.text, f.note].filter(Boolean).join('，')), ...summary].join('。') };
        }
        for (const [id, pattern] of actions) {
          if (!pattern.test(ask)) continue;
          const s = studio.get();
          if (s.view !== 'studio' && !id.startsWith('new-') && id !== 'open-library') return { text: '请先打开或新建一张图。' };
          if (id === 'toggle-grid' || id === 'toggle-rulers') {
            const enabled = id === 'toggle-grid' ? s.showGrid : s.showRulers;
            if (enabled && /^(显示|打开)/.test(ask)) return { text: '已显示。' };
            if (!enabled && /^(关闭|隐藏)/.test(ask)) return { text: '已隐藏。' };
          }
          return { text: runCommand(id) };
        }
        return null;
      },
    });
    link = current;
    const unsubscribe = studio.subscribe(() => current.update());
    return () => { unsubscribe(); current.dispose(); link = undefined; };
  }, [place]);
  useEffect(() => { link?.update(); }, [review]);
}
