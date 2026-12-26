import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import {runCopilotTurn,DEFAULT_AI_PROVIDER_CONFIG} from '@pstash/web/lib/ai-client';
import {baseComposition} from '@pstash/bio-core';
import {connect} from '../shared/connect';
import {useWorkbenchStore, type ViewMode} from '@pstash/web/store/workbench-store';
const store=useWorkbenchStore.getState;
const views:Record<ViewMode,string>={split:'分栏',map:'图谱',sequence:'序列',notebook:'笔记本'};
let previous=store().constructs, revision=0;
const current=()=>store().constructs.find(c=>c.id===store().activeConstructId);
let metrics:{source:ReturnType<typeof current>; values:ReturnType<typeof baseComposition>}|undefined;
let importing=false,notice='';
function importFile(){
  const input=document.createElement('input');
  input.type='file';input.accept='.fa,.fasta,.fna,.gb,.gbk,.dna,.ape,.embl';
  input.onchange=async()=>{
    if(!input.files?.length)return;
    const before=store().constructs.length;
    importing=true;notice='';api.update();
    try{
      await store().importFiles(input.files);
      notice=store().constructs.length>before?'已导入 '+input.files[0].name:'没有新增文档，请检查格式。';
    }catch{notice='导入失败，请核对文件。';}
    finally{importing=false;api.update();}
  };
  input.click();
  return '请选择要导入的本机文件。';
}
function documentActions(){
  const doc=current();
  if(!doc)return [];
  return [
    {id:'composition',label:'统计碱基组成和 GC 含量',agent:doc.moleculeType!=='protein',run(){
      if(current()!==doc||doc.moleculeType==='protein')return '请重新选择核酸文档。';
      const values=baseComposition(doc.sequence);
      metrics={source:doc,values};
      return 'GC '+values.gcPercent.toFixed(2)+'% · '+values.length+' nt';
    }},
    {id:'publish-map',label:'绘制出版用图谱并显示比例尺',run(){
      const s=store();
      s.setMapMode(doc.topology==='circular'?'circular':'linear');
      s.setViewMode('map');
      if(!s.publicationMode)s.togglePublicationMode();
      return '已应用出版模式。';
    }},
    ...(['svg','pdf','gb','fasta'] as const).map(format=>({
      id:'export-'+format,label:'导出'+({svg:'图谱 SVG',pdf:'图谱 PDF',gb:' GenBank',fasta:' FASTA'})[format],
      run(){
        if(current()!==doc)return '当前文档已改变。';
        store().exportConstruct(doc,format);
        return '已调用原生导出，请核对保存位置。';
      }
    }))
  ];
}
const api=connect({
  ...editor(()=>{
    const s=store(),doc=current();
    return {document:doc&&{name:doc.name,length:doc.sequence.length,topology:doc.topology},view:s.viewMode,
      map:s.mapMode,publication:s.publicationMode};
  },()=>{
    const doc=current();
    if(!doc)return [];
    return [method(editorMethods.pstash_summary,async(_,check)=>{
      const {content}=await runCopilotTurn({prompt:'Summarize current document',config:DEFAULT_AI_PROVIDER_CONFIG,
        activeConstruct:doc,vaultConstructs:[],selection:null,oligos:[]});
      check();
      if(current()!==doc)throw Error('当前文档已变化。');
      return content.split('\n\n')[0];
    }),
    method(editorMethods.pstash_view,({view,publication})=>{
      store().setViewMode(view);
      if(publication!==undefined&&store().publicationMode!==publication)store().togglePublicationMode();
      return '当前视图 · '+views[store().viewMode]+'。';
    })];
  }),

  id:'pstash',read(){
    const s=store(), active=s.constructs.find(c=>c.id===s.activeConstructId);
    if (s.constructs!==previous) {previous=s.constructs;revision++;}
    const stats=metrics&&metrics.source===active?metrics.values:undefined;
    return {busy:importing,subject:active?.name ?? 'pStash',dark:s.theme==='dark',canUndo:s.undoStack.length>0,revision,
      facts:[{text:'已打开的标签',note:String(s.openTabIds.length)},{text:'视图',note:views[s.viewMode]},
        ...(stats?[{text:'GC 含量',note:stats.gcPercent.toFixed(2)+'%'},{text:'碱基组成',note:Object.entries(stats.counts).filter(([,v])=>v).map(([k,v])=>k+' '+v).join(' · ')}]:[]),
        ...(active?[{text:'图谱',note:(s.mapMode==='circular'&&active.topology==='circular'?'环形':'线性')+(s.publicationMode?' · 出版模式':'')},{text:'序列长度',note:active.sequence.length+(active.moleculeType==='protein'?' aa':active.moleculeType==='dsDNA'?' bp':' nt')}]:[])],
      summary:[...(notice?[notice]:[]),s.quickStartOpen?'正在显示入门导览。':active?'可以切换视图，也可以打开查找。':'可以在左侧打开本机文档。']};
  },
  commands:()=>[
    {id:'import',label:'导入本机 FASTA 或 GenBank 文件',run:importFile},
    ...documentActions(),
    {id:'commands',label:'打开命令面板',keywords:'搜索 查找',run:()=>store().setCommandPaletteOpen(true)},
    {id:'settings',label:'设置',run:()=>store().setSettingsOpen(true)},
    {id:'theme',label:'切换主题',agent:false,run:()=>store().toggleTheme()},
    {id:'guide',label:'打开手册',run:()=>{store().openGuide();}},
    {id:'redo',label:'重做',agent:!!store().redoStack.length,run:()=>store().redo()},
    {id:'shortcuts',label:'查看快捷键',run:()=>store().setShortcutsOpen(true)},
    {id:'quick-start',label:store().quickStartOpen?'关闭入门导览':'打开入门导览',run:()=>store().setQuickStartOpen(!store().quickStartOpen)},
    ...(store().activeConstructId ? [
      {id:'find',label:'查找',run:()=>store().setFindBarOpen(true)},
      ...(Object.keys(views) as ViewMode[]).map(mode=>({id:'view-'+mode,label:'切换到'+views[mode]+'视图',
        run:()=>store().setViewMode(mode)}))
    ] : [])
  ],
  panels:[{id:'sidebar',label:'pStash Copilot',open:()=>store().setAiSidebarOpen(true)},
    {id:'inline',label:'行内 AI',open:()=>store().setInlineAiOpen(true)}],
  setDark(dark){if((store().theme==='dark')!==dark)store().toggleTheme();},
  undo:()=>store().undo()
});
useWorkbenchStore.subscribe(()=>api.update());
export const toggleAssistant=api.toggle;
