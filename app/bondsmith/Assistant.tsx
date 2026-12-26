import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import { useEffect, useRef, useState } from 'react';
import { drawValidateStructure, exportOpenInFigsmith, exportStructureDialog, refreshProperties, type CompoundPropertiesDto, type StudyState } from '@bondsmith/web/ipc/client';
import type { KeyBinding } from '@bondsmith/web/data/keymaps';
import type { DrawSelection } from '@bondsmith/web/canvas/DrawCanvas';
import type { SpectraState } from '@bondsmith/web/canvas/SpectraCanvas';
import { connect } from '../shared/connect';
import { readColors, wasOpen, type Fact } from '../shared/bridge';
import { browserFiles } from './browser';

const COLORS = {
  panel: 'bg-panel', elev: 'bg-elevated', ink: 'ink-primary', text: 'ink-secondary',
  mute: 'ink-muted', line: 'border-subtle', edge: 'border-strong', 'hover-bg': 'bg-hover',
  inverse: 'ink-on-accent', amber: 'lint-warning', error: 'lint-error', 'font-sans': 'font-ui',
};

interface Snapshot {
  study: StudyState | null;
  properties: CompoundPropertiesDto;
  activeMode: 'draw' | 'spectra' | 'assign';
  activeTool:string;
  selection:DrawSelection;
  spectra: SpectraState;
  multiplets: readonly unknown[];
  assignLinks: readonly unknown[];
  dirty: boolean;
  revision: number;
  palette: readonly KeyBinding[];
  theme: string;
  setDark(dark: boolean): void;
  openNative(): void;
  execute(action: string): Promise<void>;
  importStructure(path:string):Promise<string>;
  updateProperties(p:CompoundPropertiesDto):void;
}

function read(s: Snapshot) {
  const { study, properties: p, spectra } = s;
  const facts: Fact[] = [], summary: string[] = [];
  const subject = study?.document_name ?? '正在读取化学项目…';
  // The upstream component has preview constants while WASM boots. They are
  // not the user's results, even though they resemble the example document.
  if (study) {
    const active = study.compounds.find(c => c.active);
    facts.push({ text: active?.label ?? p.label, note: p.formula });
    facts.push({text:'当前模式',note:({draw:'结构绘制',spectra:'谱图',assign:'归属'})[s.activeMode]});
    if (active) facts.push({text:'当前结构',note:active.atoms+' 个原子'});
    if (s.activeMode==='draw') facts.push({text:'绘图工具',note:s.activeTool},
      {text:'当前选中',note:s.selection.atoms.length+' 个原子、'+s.selection.bonds.length+' 个键'});
    if (s.activeMode !== 'draw' && spectra.loadedFolder) {
      facts.push({ text: spectra.loadedFolder.split('/').at(-1)!, note: spectra.nucleus });
      facts.push({ text: '多重峰', note: String(s.multiplets.length) }, { text: '归属关联', note: String(s.assignLinks.length) });
      summary.push(`当前谱图有 ${s.multiplets.length} 组多重峰，已建立 ${s.assignLinks.length} 条归属关联。`);
      if (!spectra.solventRefMatched && !spectra.manualShiftDeltaPpm) facts.push({ text: '请核对溶剂参照峰', warn: true });
    } else if (active?.atoms && p.formula) {
      facts.push({ text: '相对分子质量', note: p.ciaaw_mw.toFixed(3) },
        { text: '精确质量', note: p.codata_exact_mass.toFixed(6) });
      summary.push(`分子式为 ${p.formula}，精确质量为 ${p.codata_exact_mass.toFixed(6)}。`);
    }
    if (p.warnings?.length) {
      facts.push({ text: '结构检查', note: `${p.warnings.length} 条提示`, warn: true });
      summary.push('请查看检查器中的结构提示。');
    }
  }
  return { subject, facts, summary, dark: s.theme === 'dark', busy: !study, revision: s.revision,
    canUndo: !!study && s.dirty, colors: readColors(document.documentElement, COLORS) };
}

export function useAssistant(snapshot: Snapshot) {
  const current = useRef(snapshot);
  current.current = snapshot;
  const seen=useRef({key:'',revision:0});
  const link = useRef<ReturnType<typeof connect> | null>(null);
  const [open, setOpen] = useState(wasOpen);
  useEffect(() => {
    const connection = connect({
      id: 'bondsmith',
      ...editor(()=>{
        const s=current.current;
        return {mode:s.activeMode,tool:s.activeTool,selection:s.selection,
          compound:s.study?.compounds.find(c=>c.active),properties:s.study?read(s).facts:[]};
      },()=>{
        const s=current.current;
        if(!s.study)return [];
        return [method(editorMethods.bondsmith_mode,async({mode})=>{
          await s.execute(mode==='assign'?'mode.assign_si':'mode.'+mode);
          await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
          if(current.current.activeMode!==mode)throw Error('工具未切换，请核对当前项目。');
          return '当前工作区 · '+mode;
        }),
        ...(s.activeMode==='draw'&&s.study.compounds.some(c=>c.active&&c.atoms)?[
          method(editorMethods.bondsmith_check,async({fields},check)=>{
            const [p,report]=await Promise.all([refreshProperties(),drawValidateStructure()]);
            check();
            if(!p||p.compound_id!==current.current.study?.active_id||s.revision!==current.current.revision)
              throw Error('结构已变化或没有可用结果。');
            const results={formula:p.formula,mass:'相对分子质量 '+p.ciaaw_mw.toFixed(3),
              exactMass:'精确质量 '+p.codata_exact_mass.toFixed(6),validation:report.error_count+' 项错误、'+report.warning_count+' 项警告'};
            return fields.map(k=>results[k]).join(' · ');
          })]:[])];
      }),

      read: () => {
        setOpen(wasOpen());
        const s=current.current, key=JSON.stringify([s.revision,s.study?.active_id,s.selection]);
        if (seen.current.key!==key) seen.current={key,revision:seen.current.revision+1};
        return {...read(s),revision:seen.current.revision};
      },
      setDark: dark => current.current.setDark(dark),
      undo: () => { void current.current.execute('history.undo'); },
      panels: [{ id: 'ai', label: 'BondSmith AI 与 MCP', open: () => current.current.openNative() }],
      commands() {
        const s=current.current;
        const active=s.study?.compounds.find(c=>c.active);
        const ready=s.activeMode==='draw' && active;
        const check=()=>{
          const now=current.current;
          if (now.activeMode!=='draw' || s.study?.active_id!==now.study?.active_id || s.revision!==now.revision)
            throw new Error('当前结构已变化，请重新操作。');
        };
        return [
          ...(ready?[{id:'structure.import',label:'追加本机结构文件到当前画布',note:'MOL、SDF、CDX、CDXML 或 BondSmith 文件',run:async()=>{
            const [file]=await browserFiles.pickFiles(['mol','sdf','cdx','cdxml','svg','png','pdf','json'],false);
            if (!file) return '已取消。';
            check();
            return s.importStructure(file.path);
          }}]:[]),
          ...(ready && active.atoms ? [
            {id:'structure.properties',label:'计算分子性质并检查结构',run:async()=>{
              const [p,report]=await Promise.all([refreshProperties(),drawValidateStructure()]);
              check();
              if (!p || p.compound_id!==active.id) throw new Error('当前结构没有可用的计算结果。');
              s.updateProperties(p);
              return '分子式 '+p.formula+'，相对分子质量 '+p.ciaaw_mw.toFixed(3)+'，精确质量 '+p.codata_exact_mass.toFixed(6)+
                '。结构检查发现 '+report.error_count+' 项错误、'+report.warning_count+' 项警告。';
            }},
            ...(['svg','png','pdf'] as const).map(format=>({id:'structure.'+format,label:'导出当前结构 '+format.toUpperCase(),run:async()=>{
              const saved=await exportStructureDialog(format);
              if (saved.cancelled) return '已取消。';
              if (!saved.result?.ok) throw new Error(saved.message);
              return '已请求导出当前结构的 '+format.toUpperCase()+' 文件。';
            }}))
          ]:[]),
          {id:'ui.command_palette',label:'打开命令面板',run:()=>s.execute('ui.command_palette')},
          ...s.palette.map(({action, description, keywords, scope})=>({
            id:action, keywords, label:action==='export.open_figsmith'?'将结构送到组图':description,
            // A hovered atom or bond is not a stable selection while using the assistant.
            agent:!!s.study && (scope==='Global' || (scope==='DrawOpenSpace' && s.activeMode==='draw')
              || (scope==='Spectra' && s.activeMode==='spectra'))
              && !/^(?:clipboard\.|ai\.|history\.undo|ui\.toggle_ai|ui\.check_updates|view\.toggle_theme|structure\.(?:cleanup_2d|clear))/.test(action),
            run:async()=>action==='export.open_figsmith' ? (await exportOpenInFigsmith()).message : s.execute(action),
          }))
        ];
      },
      say: async text => {
        const s = current.current;
        if (/^(?:请|帮我)?(?:打开|显示)?命令面板[。？]?$/.test(text)) {
          await s.execute('ui.command_palette');
          return { text: '已调用命令面板。' };
        }
        if (/发到组图|送到组图|传到组图|发送到组图/.test(text)) {
          try { return { text: (await exportOpenInFigsmith()).message }; }
          catch (error) { return { text: error instanceof Error ? error.message : '组图没有确认收到文件。' }; }
        }
        if (/^(?:请|帮我)?(?:打开|切换到|查看|显示)?(?:核磁|谱图|一维核磁|NMR|氢谱)[。？]?$/i.test(text)) {
          await s.execute('mode.spectra');
          return { text: '已切换到谱图。' };
        }
        if (/分子量|分子质量|精确质量|分子式/.test(text) && s.study && s.properties.formula) {
          const p = s.properties;
          return { text: `${p.label} 的分子式为 ${p.formula}，相对分子质量为 ${p.ciaaw_mw.toFixed(3)}，精确质量为 ${p.codata_exact_mass.toFixed(6)}。` };
        }
        if (/InChIKey|CIP|整理二维|清理二维/i.test(text))
          return { text: '网页版不含 RDKit，无法生成 InChIKey、标注 CIP 或自动整理二维结构。' };
        return null;
      },
    });
    link.current = connection;
    const sync = () => setOpen(wasOpen());
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('storage', sync);
      connection.dispose();
      link.current = null;
    };
  }, []);
  useEffect(() => { link.current?.update(); });
  return { open, toggle: () => { link.current?.toggle(); setOpen(wasOpen()); } };
}
