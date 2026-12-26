// Connects SigCurve to the shared assistant panel. Every number comes from SigCurve's own engine.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnalysisResult, CellRef, DataTable, GuardrailDiagnostic, SigCurveWorkspace } from '@sigcurve/stat-core';
import { parseNaturalLanguageIntent } from '@sigcurve/stat-core';
// @ts-expect-error SigCurve keeps this to itself; plugin.mjs exports it while building
import { buildFindingsAndHeadline } from '@sigcurve/stat-core/src/agentic/auto-analyze';
// @ts-expect-error same here
import { buildHeroKpis } from '@sigcurve/web/components/AnalysisView';
import { AssistantDrawer, type AssistantDrawerProps, type AssistantTab } from '@sigcurve/web/components/AssistantDrawer';
import { resolveStudioContextTargets, useStudio } from '@sigcurve/web/store/workspaceStore';
import { SigCurveComputeClient } from '@sigcurve/web/workers/computeClient';
import { findHost, readColors, rememberOpen, wasOpen, type Fact, type Question, type Reply, type ToolState } from '../shared/bridge';
import { commandById, findCommands, listCommands, reportOf } from '../shared/commands';
import { downloadSceneExport, downloadWorkspaceExport, previewImportFile } from '@sigcurve/web/store/importers';
import { buildResolvedPlotScene } from '@sigcurve/web/store/plotScene';
import { runIntent, understand } from './commands';
import { statsOperations } from './operations';
import { zhTerm } from './terms';

const PANELS: { id: AssistantTab; label: string }[] = [
  { id: 'auto-analyze', label: '自动分析' }, { id: 'reviewer', label: '审稿检查' }, { id: 'sub-ai', label: '用我的 AI' }, { id: 'activity', label: '操作记录' },
];
const NO_DIAGNOSTICS = { assumptions: null, outliers: null, groupEntries: [], normalityPassed: null, variancePassed: null, flaggedOutlierCount: 0, activeExclusionCount: 0, issueCount: 0 };
const whatIf = new SigCurveComputeClient();

interface Cell { where: string; value: number; others: number[]; column: string }

function readCell(table: DataTable, ref: CellRef): Cell | null {
  const { columnId, subcolumnIndex: sub, rowIndex: row } = ref;
  const make = (where: string, column: string, value: unknown, others: unknown[]) => typeof value === 'number' ? { where, column, value, others: others.filter((v): v is number => typeof v === 'number') } : null;
  if (table.kind === 'xy') {
    const ser = table.series.find((x) => x.id === columnId);
    return ser ? make(`${ser.name}，${table.xTitle || 'X'} = ${table.xValues[row]}`, ser.name, ser.subcolumns[sub]?.[row], ser.subcolumns.filter((_, i) => i !== sub).map((c) => c[row])) : null;
  }
  if (table.kind === 'grouped') {
    const group = table.groups.find((x) => x.id === columnId);
    return group ? make(`${group.name}，${table.rowLabels[row]}`, group.name, group.subcolumns[sub]?.[row], group.subcolumns.filter((_, i) => i !== sub).map((c) => c[row])) : null;
  }
  if (table.kind === 'column') {
    const col = table.columns.find((x) => x.id === columnId);
    return col ? make(`${col.name}，第 ${row + 1} 行`, col.name, col.values[row], []) : null;
  }
  if (table.kind === 'nested') {
    const group = table.groups.find((x) => x.id === columnId), rep = group?.replicates[sub];
    return group && rep ? make(`${group.name}，${rep.name}`, group.name, rep.values[row], []) : null;
  }
  return null;
}

function rowCount(t: DataTable): number {
  if (t.kind === 'xy') return t.xValues.length;
  if (t.kind === 'grouped' || t.kind === 'contingency') return t.rowLabels.length;
  if (t.kind === 'column') return Math.max(0, ...t.columns.map((c) => c.values.length));
  if (t.kind === 'survival') return t.arms.reduce((n, a) => n + a.times.filter((v) => v !== null).length, 0);
  if (t.kind === 'nested') return t.groups.reduce((n, g) => n + g.replicates.reduce((m, r) => m + r.values.length, 0), 0);
  if (t.kind === 'multiple_variables') return Math.max(0, ...t.columns.map((c) => c.values.length));
  return t.slices.length;
}

function numbers(result: AnalysisResult | undefined, table: DataTable, column?: string) {
  if (!result) return null;
  const fit = result.kind === 'nonlinear_regression' ? Math.max(0, result.fits.findIndex((f) => f.seriesName === column)) : 0;
  const k = buildHeroKpis(result, table, NO_DIAGNOSTICS, fit, () => {});
  if (!k.length) return null;
  return result.kind === 'nonlinear_regression'
    ? { value: String(k[0].value), left: `95% CI ${k[1].value}`, right: String(k[3].value) }
    : { value: String(k[0].value), left: String(k[0].label), right: k[1] ? String(k[1].value) : '' };
}

function summarize(result: AnalysisResult, table: DataTable, name: string): string[] {
  if (result.kind === 'nonlinear_regression') {
    const parts = result.fits.map((f, i) => {
      const half = f.converged && f.parameters.find((p) => p.name === 'HalfLife'); // more use than the span SigCurve puts first
      if (half) return `${f.seriesName} 的半衰期是 ${Number(half.value.toPrecision(3))}${table.kind === 'xy' && table.xUnits ? ` ${table.xUnits}` : ''}`;
      const k = buildHeroKpis(result, table, NO_DIAGNOSTICS, i, () => {})[0]; return f.converged ? `${f.seriesName} 的 ${String(k.label).replace(` (${f.seriesName})`, '')} 是 ${k.value}` : `${f.seriesName} 没有收敛`;
    });
    return [parts.join('，') + '。'];
  }
  const { headlineSummary, findings } = buildFindingsAndHeadline(table, name, result, []);
  if (/p N\/A/.test(headlineSummary)) return ['这组数据算不出 p 值。每组至少要有 2 个样本，而且数值不能都一样。', ...findings.slice(0, 1)];
  return [headlineSummary, ...findings.slice(0, 3)];
}

const flip = (ws: SigCurveWorkspace, tableId: string, exclusionId: string): SigCurveWorkspace => ({ ...ws, tables: ws.tables.map((t) => t.id === tableId ? { ...t, exclusions: t.exclusions.map((e) => e.id === exclusionId ? { ...e, active: !e.active } : e) } : t) });

// Use the selected source and native export path, including its provenance metadata.
function figureActions(s:ReturnType<typeof useStudio>){
  const {table,linkedPlot:plot,linkedAnalysis:analysis}=resolveStudioContextTargets(s);
  const actions=[];
  if (table) {
    const linked=analysis?.sourceId===table.id ? analysis : undefined;
    actions.push({id:'create-plot',label:'用当前表新建图',note:linked?.name ?? table.name,run:()=>{
      const created=s.addPlot(table.id,{analysisId:linked?.id});
      return '已新建“'+created.name+'”。';
    }});
  }
  if (plot) {
    for (const fmt of ['svg','pdf','png300','png600'] as const) {
      const format=fmt.startsWith('png') ? 'PNG '+fmt.slice(3)+' DPI' : fmt.toUpperCase();
      actions.push({id:'plot-'+fmt,label:'导出当前图为 '+format,note:plot.name,run:()=>{
        const scene=buildResolvedPlotScene(plot,s.workspace,s.snapshot,s.resolvedTables,{mode:'export'});
        if (!scene) throw new Error('无法为当前图生成导出文件。');
        downloadSceneExport(scene,plot.name,fmt,{workspace:s.workspace,snapshot:s.snapshot,snapshotFresh:s.snapshotFresh});
        return '已请求导出“'+plot.name+'”的 '+format+' 文件。';
      }});
    }
  }
  for (const fmt of ['xlsx','sigcurve'] as const) {
    const label=fmt==='xlsx' ? '导出全部表格为 Excel（XLSX）' : '导出可编辑的 SigCurve 工作区';
    actions.push({id:'workspace-'+fmt,label,run:()=>{
      downloadWorkspaceExport(s.workspace,fmt);
      return '已请求'+label+'。';
    }});
  }
  return actions;
}

export function SharedAssistant(props: AssistantDrawerProps) {
  const s = useStudio();
  const host = useMemo(findHost, []);
  const [asked, setAsked] = useState<AssistantTab | null>(null); // a native panel opened from ours
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [other, setOther] = useState<{ key: string; result?: AnalysisResult } | null>(null);
  const native = asked ?? (s.assistantTab === 'auto-analyze' ? null : s.assistantTab);

  const target = resolveStudioContextTargets(s);
  const table = target.table && (s.resolvedTables[target.table.id] ?? target.table);
  const analysis = s.activeAnalysis ?? target.linkedAnalysis;
  const result = s.snapshotFresh && analysis ? s.snapshot.results[analysis.id] : undefined;

  // The first point someone set aside in this table, with its written reason.
  const exclusion = target.table?.exclusions.find((e) => !settled.has(e.id));
  const cell = exclusion && target.table ? readCell(target.table, exclusion.cellRef) : null;
  const issue: GuardrailDiagnostic | undefined = cell ? undefined : s.snapshot.diagnostics.find((d) => d.quickFix && d.severity !== 'info' && [target.table?.id, analysis?.id, target.plot?.id].includes(d.targetId) && !s.dismissedGuardrails.has(d.id) && !settled.has(d.id));

  // Work out the same analysis with that point the other way round, without touching the data.
  const wanted = s.assistantOpen && !native && exclusion && cell && analysis ? `${s.snapshot.evaluatedAt}|${analysis.id}|${exclusion.id}|${exclusion.active}` : '';
  useEffect(() => {
    if (!wanted || !target.table || !exclusion || !analysis) return;
    let live = true;
    whatIf.evaluate(flip(s.workspace, target.table.id, exclusion.id), { previousSnapshot: s.snapshot, dirtyNodeIds: [target.table.id] })
      .then((r) => { if (live && r) setOther({ key: wanted, result: r.snapshot.results[analysis.id] }); }, () => { if (live) setOther({ key: wanted }); });
    return () => { live = false; };
  }, [wanted]);

  let question: Question | null = null;
  if (exclusion && cell && table) {
    const now = numbers(result, table, cell.column), then = other?.key === wanted ? numbers(other.result, table, cell.column) : null;
    const out = exclusion.active ? now : then, kept = exclusion.active ? then : now;
    question = {
      id: exclusion.id, title: `${cell.value} 这个点要不要算进去？`,
      why: `${cell.where}。${cell.others.length ? `同一条件的其他重复是 ${cell.others.join('、')}。` : ''}${exclusion.reason ? `排除时写的原因：${exclusion.reason}` : ''}`,
      options: [{ id: 'out', name: '排除', ...out, current: exclusion.active }, { id: 'in', name: '算进去', ...kept, current: !exclusion.active }],
      hint: '原始值都会保留',
    };
  } else if (issue?.quickFix) {
    question = { id: issue.id, title: issue.title, why: issue.message, options: [{ id: 'keep', name: '先不改', current: true }, { id: 'fix', name: issue.quickFix.label, current: false }], hint: '改了可以撤销' };
  }

  const facts: Fact[] = [];
  facts.push({text:'当前视图',note:({tables:'数据表',transforms:'数据变换',analyses:'分析结果',graphs:'图表',layouts:'组图'})[s.section]});
  if (s.selectedElement) facts.push({text:'选中图元',note:String(zhTerm(s.selectedElement.kind))});
  if (s.activeModal) facts.push({text:'当前窗口',note:String(zhTerm(s.activeModal))});
  if (table) facts.push({ text: table.name, note: `${rowCount(table)} ${table.kind === 'survival' ? '人' : table.kind === 'nested' ? '个值' : '行'}` });
  if (target.linkedPlot) facts.push({text:'当前图',note:target.linkedPlot.name});
  if (target.linkedPlot?.errorBar) facts.push({text:'误差线',note:target.linkedPlot.errorBar.toUpperCase()});
  if (analysis) {
    const bad = result?.kind === 'nonlinear_regression' ? result.fits.filter((f) => !f.converged).length : 0;
    facts.push({ text: analysis.name, note: !result ? '没有结果' : bad ? `${bad} 条没有收敛` : result.kind === 'nonlinear_regression' ? '已收敛' : '已完成', warn: !result || bad > 0 });
  }
  const off = table?.exclusions.filter((e) => e.active).length ?? 0;
  if (off) facts.push({ text: '排除的点', note: `${off} 个` });
  if (table) facts.push({ text: '审稿检查', note: `${s.integrityAudit.score}/100`, warn: s.integrityAudit.criticalCount > 0 });

  const revision = useRef(0), seen = useRef({workspace:s.workspace,activeId:s.activeId});
  if (seen.current.workspace !== s.workspace || seen.current.activeId!==s.activeId) {
    seen.current = {workspace:s.workspace,activeId:s.activeId};
    revision.current++;
  }

  const state: ToolState = {
    open: s.assistantOpen && !native, dark: s.theme === 'dark', colors: {}, subject: s.workspace.name, facts, question, canUndo: s.canUndo, revision: revision.current, busy: s.computing,
    summary: s.computing ? ['正在计算。'] : table ? (result && analysis ? summarize(result, table, analysis.name) : analysis ? ['当前分析还没有可用结果。'] : ['这张表还没有分析。可以让我自动选方法，也可以直接说要做什么。']) : ['还没有数据。先新建或导入一张表。'],
  };
  if (s.activeModal==='import-wizard') {
    const file=s.pendingImportPreview?.fileName;
    state.subject=file || '导入数据';
    state.facts=file ? [{text:'导入预览',note:file}] : [];
    state.summary=[file ? '尚未应用。请在左侧核对数据，再决定是否导入。' : '请在左侧选择要导入的数据。'];
    state.question=null;
    state.canUndo=false;
  }

  // Back to our panel if that is where the native one was opened from.
  const closeNative = () => { setAsked(null); s.openAssistant('auto-analyze'); if (!asked) s.closeAssistant(); };
  const live = { s, question, exclusion, issue, tableId: target.table?.id, plotId:target.linkedPlot?.id };
  const latest = useRef(live); latest.current = live;

  useEffect(() => {
    if (!host) return;
    if (wasOpen()) s.openAssistant('auto-analyze');
    const settle = (id: string) => setSettled((prev) => new Set(prev).add(id));
    const choose = (questionId: string, option: string): string => {
      const { s, exclusion, issue, tableId } = latest.current;
      if (exclusion?.id === questionId && tableId) {
        if (exclusion.active !== (option === 'out')) s.toggleCellExclusion(tableId, exclusion.cellRef, exclusion.reason);
        settle(questionId);
        return option === 'out' ? '已排除这个点' : '已算入这个点';
      }
      if (issue?.id === questionId) { if (option === 'fix') s.applyGuardrailFix(issue); settle(questionId); return option === 'fix' ? `已处理：${issue.quickFix?.label}` : '先不改'; }
      return '';
    };
    const openNative = (panel: string) => { setAsked(panel as AssistantTab); latest.current.s.openAssistant(); };
    // Answer with what SigCurve reported, not with what we hoped would happen.
    const carryOut = async (label: string, action: () => void): Promise<Reply> => {
      const before = latest.current.s.activeModal, notice = await reportOf(action), modal = latest.current.s.activeModal;
      if (notice) return { text: notice };
      return { text: modal && modal !== before ? `已打开“${label}”，在左边继续。` : `已执行“${label}”。` };
    };
    // These are local menu commands. Updating, publishing and AI connections stay manual.
    const actions = () => {
      const {s,plotId,tableId}=latest.current;
      if (s.activeModal==='import-wizard') return [{id:'cancel-import',label:'取消导入',note:'关闭预览，保留原工作区'}];
      const menu=listCommands(({id}) =>
        /^(view-(split|data|analyze|plot|compose)|style-.+|run-.+|open-analyze-dialog|preset-.+|clone-family|export-.+|fixture-.+|tool-(quick-start|help-guide|critique-figure|import|import-instrument|new-table|verify|code|methods|send-figsmith|audit-log|redo))$/.test(id)
      );
      return [
        ...(plotId ? [{id:'error-sem',label:'误差线改成 SEM'}] : []),
        ...(tableId ? [{id:'descriptive',label:'描述性统计'}] : []),
        ...figureActions(s).map(({run,...item})=>item),
        ...menu.map(c => c.id.startsWith('fixture-') ? {...c, label:'打开示例 · '+c.label, note:'切换工作区'} : c),
      ];
    };
    const run = async (id: string): Promise<Reply> => {
      const {s,plotId,tableId}=latest.current;
      if (s.activeModal==='import-wizard') {
        if (id!=='cancel-import') return {text:'请先完成或取消导入。'};
        s.setPendingImportPreview(null);
        s.setActiveModal(null);
        return {text:'已取消导入，原工作区未变。'};
      }
      const action=figureActions(s).find(item=>item.id===id);
      if (action) return {text:action.run()};
      // Use the active table and plot. The free-text parser otherwise falls back to the first one.
      if (id==='error-sem' && plotId) {
        s.updatePlot(plotId,p=>({...p,errorBar:'sem'}),'Set error bars to SEM');
        s.setSelection('graphs',plotId);
        return {text:'已将当前图的误差线设为 SEM。'};
      }
      if (id==='descriptive' && tableId) {
        const intent=parseNaturalLanguageIntent('descriptive',s.workspace);
        const spec=intent.params.analysisSpec;
        if (spec?.kind!=='descriptive') return {text:'当前表无法进行描述性统计。'};
        s.addAnalysis(tableId,intent.title,spec);
        return {text:'已提交描述性统计，请查看统计结果。'};
      }
      const c = commandById(id);
      if (!c) return { text: '这个功能现在用不了。' };
      if (id === 'tool-send-figsmith') {
        const ok = await latest.current.s.sendFigureToFigSmith();
        return {text:ok?'对方已接收 SVG。':'未确认接收，请查看提示。'};
      }
      return carryOut(c.label, c.run);
    };
    return host.attach('sigcurve', {
      ...statsOperations(()=>latest.current.s,()=>revision.current),
      panels: PANELS, choose, actions, run, openNative,
      async take(files) {
        if (files.length !== 1 || !/\.(csv|tsv)$/i.test(files[0].name)) throw new Error('统计一次接收一个 CSV 或 TSV 文件。');
        const {name,bytes}=files[0];
        const preview=previewImportFile(name,new Uint8Array(bytes));
        const {s}=latest.current;
        s.setPendingImportPreview(preview);
        s.setActiveModal('import-wizard');
        for(let i=0;i<80;i++){
          await new Promise(r=>setTimeout(r,50));
          const now=latest.current.s;
          if (now.pendingImportPreview===preview && now.activeModal==='import-wizard') return '“统计”已打开 '+name+' 的导入预览。请核对列和数值后确认导入。';
        }
        throw new Error('没有确认统计打开导入预览。');
      },
      setOpen: (open) => { const { s } = latest.current; if (open) s.openAssistant('auto-analyze'); else s.closeAssistant(); },
      setDark: (dark) => latest.current.s.setTheme(dark ? 'dark' : 'light'),
      undo: () => { latest.current.s.undo(); setSettled((prev) => new Set([...prev].slice(0, -1))); }, // and ask again
      say: (text) => {
        const { s, question } = latest.current;
        if (s.activeModal==='import-wizard') return run(text==='取消导入' ? 'cancel-import' : '');
        if (/^(?:请|帮我|做|运行)*描述性?统计[。！]?$/.test(text)) return run('descriptive');
        if (/^(?:请|帮我|把)*误差线(?:改成|改为|设为|换成)?\s*SEM[。！]?$/i.test(text)) return run('error-sem');
        if (/^(请|帮我)?撤销/.test(text)) { if (!s.canUndo) return { text: '没有可以撤销的操作。' }; s.undo(); return { text: '已撤销上一步。' }; }
        if (question?.options[0].id === 'out') {
          if (/恢复|算进|算上|保留|不要?排除/.test(text)) return { text: `${choose(question.id, 'in')}，结果已重算。` };
          if (/^(请|帮我|把)?.{0,8}(排除|去掉|剔除)/.test(text)) return { text: `${choose(question.id, 'out')}，结果已更新。` };
        }
        if (/送|发送|传到|传给|导出到/.test(text) && /组图|拼图|figsmith|scicompose/i.test(text)) return run('tool-send-figsmith');
        if (/^(?:请|帮我|打开|加载|看看|试用|一个)*(?:示例|样例|演示)(?:数据|项目)?[。！]?$/.test(text)) {
          return {text:'想切换到哪个示例工作区？',choices:actions().filter(c=>c.id.startsWith('fixture-'))};
        }
        const meant = understand(text), hits = findCommands(text);
        if (meant && /audit_peer_review|critique_figure/.test(meant.intent.actionKind)) { openNative('reviewer'); return { text: '已打开审稿检查。' }; }
        if (hits.length === 1 && hits[0].sure) return run(hits[0].command.id);
        if (meant) return carryOut(meant.intent.title, () => runIntent(meant.text));
        if (hits.length) return { text: '你要的是哪一个？', choices: hits.map(({ command: c }) => ({ id: c.id, label: c.label, note: c.group })) };
        return { text: '可以说“做单因素方差分析”“误差线改成 SEM”或“换成小提琴图”。' };
      },
    });
  }, [host]);

  useEffect(() => {
    if (!host) return;
    document.documentElement.dataset.docked = String(!native);
    const app = document.querySelector('.app');
    if (app) state.colors = readColors(app);
    host.update('sigcurve', state);
  });
  // Closing one of the native panels leads back to ours the next time.
  const before = useRef(false);
  useEffect(() => {
    if (!host) return;
    if (before.current && !s.assistantOpen && native) closeNative();
    if (before.current !== s.assistantOpen && !native) rememberOpen(s.assistantOpen);
    before.current = s.assistantOpen;
  }, [s.assistantOpen]);

  if (!host) return <AssistantDrawer {...props} />;
  return <AssistantDrawer {...props} open={s.assistantOpen && !!native} initialTab={native ?? 'auto-analyze'} onClose={closeNative} />;
}
