import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import {connect} from '../shared/connect';

type Degree = {id:string;degree:number};
declare global {
  interface Window {
    bpCy?:{
      summary?:{name:string;nodeCount:number;edgeCount:number};level:number;redo:number;dark:boolean;
      undoLastEdit():void;redoLastEdit():void;setMode(mode:'light'|'dark'):void
      active:string;topology:number;running:boolean;selected:string[];edges:string[];positions:unknown;ready:boolean;
      nodeName(id:string):string;
      degrees():Degree[];select(ids:string[]):void;expand():void;exportFigure(format:string):Promise<void>;
    };
    bpCyFiles?:Record<'open'|'image'|'table',()=>void>;
    bpCyLayout?:{id:string;apply(name:string):Promise<void>};
  }
}
const buttons=[
  ['data','数据'],['edit','编辑'],['select','选择'],['layout','布局'],['analysis','分析'],['tools','工具'],['apps','应用'],['help','帮助']
].map(([id,label])=>['toolbar-'+id+'-menu-menu-button',label]).concat([
  ['onboarding-welcome-skip','跳过导览'],['onboarding-welcome-next','导览下一步'],
  ['empty-workspace-take-tour','查看导览'],['fit-button','适应屏幕'],['apply-layout-button','应用布局'],
  ['network-browser-panel-workspace-tab','工作区'],['network-browser-panel-style-tab','样式'],
  ['network-browser-panel-filter-tab','筛选'],['network-browser-panel-annotations-tab','注释'],
  ['table-browser-nodes-tab','节点表'],['table-browser-edges-tab','边表'],['table-browser-network-tab','网络表']
]);
let result:{id:string;topology:number;leaders:string[];peak:number}|undefined;
let revision=0, previous:unknown[]=[];
const names=(cy:NonNullable<Window['bpCy']>,ids:string[])=>ids.slice(0,5).map(cy.nodeName).join('、')+(ids.length>5?'等':'');
function analysis(cy:NonNullable<Window['bpCy']>) {
  if(!result || result.id!==cy.active || result.topology!==cy.topology)return '';
  return '最大总度数（入度 + 出度）为 '+result.peak+'，对应 '+result.leaders.length+' 个节点：'+names(cy,result.leaders)+'。';
}
function hubs() {
  const cy=window.bpCy!;
  const degrees=cy.degrees();
  if(!degrees.length) return '该网络还没有节点。';
  const peak=degrees.reduce((m,n)=>Math.max(m,n.degree),0);
  const leaders=degrees.filter(n=>n.degree===peak).map(n=>n.id);
  cy.select(leaders);
  result={id:cy.active,topology:cy.topology,leaders,peak};
  return analysis(cy);
}
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
async function chooseNetwork() {
  window.bpCyFiles!.open();
  for(let i=0;i<40;i++){
    await frame();
    const picker=document.querySelector<HTMLInputElement>('[data-testid="file-upload-dropzone"] input[type=file]');
    if (picker) {picker.click();return '请在系统对话框中选择本机网络文件。';}
  }
  return '请在左侧选择本机网络文件。';
}
const link=connect({
  id:'cytoscape',
  ...editor(()=>{
    const cy=window.bpCy;
    if(!cy?.ready||!cy.summary)return {loaded:false};
    return {network:cy.summary,selected:cy.selected.slice(0,100),selectedEdges:cy.edges.slice(0,100),
      nodes:cy.degrees().slice(0,150).map(n=>({...n,name:cy.nodeName(n.id)}))};
  },()=>{
    const cy=window.bpCy;
    if(!cy?.ready||!cy.summary||cy.running)return [];
    return [method(editorMethods.cytoscape_select,async({ids,neighbors},check)=>{
        const valid=new Set(cy.degrees().map(n=>n.id));
        const names=new Map<string,string|null>();
        for(const id of valid){
          const name=cy.nodeName(id);
          names.set(name,names.has(name)?null:id);
        }
        const resolved=ids.map(id=>{
          if(valid.has(id))return id;
          const match=names.get(id);
          if(!match)throw Error('找不到唯一的节点，请核对编号或名称。');
          return match;
        });
        cy.select([...new Set(resolved)]);
        await frame();check();
        if(neighbors&&ids.length&&window.bpCy?.active===cy.active){
          window.bpCy.expand();await frame();
        }
        return '选中 '+(window.bpCy?.selected.length??0)+' 个节点。';
      }),
      ...(window.bpCyLayout?.id===cy.active?[method(editorMethods.cytoscape_layout,async({layout})=>{
          await window.bpCyLayout!.apply(layout);await frame();await frame();
          return '已应用 '+layout+' 布局。';
        })]:[])];
  }),

  read(){
    const cy=window.bpCy, network=cy?.summary;
    const now=[cy?.active,cy?.topology,cy?.positions,cy?.selected,cy?.edges];
    if(now.some((v,i)=>v!==previous[i])){revision++;previous=now;}
    if(result && (cy?.active!==result.id || cy.topology!==result.topology))result=undefined;
    const name=document.querySelector('[data-testid=workspace-name-panel]')?.textContent?.trim();
    return {
      subject:network?.name || name || 'Cytoscape Web',busy:!cy||cy.running,dark:cy?.dark,
      canUndo:!!cy?.level,revision,
      facts:network?[{text:'节点',note:String(network.nodeCount)},{text:'边',note:String(network.edgeCount)}]:[],
      summary:network && cy?[analysis(cy),'已选 '+cy.selected.length+' 个节点、'+cy.edges.length+' 条边。'+names(cy,cy.selected)].filter(Boolean):[document.querySelector('[data-testid=onboarding-welcome-dialog]')?
        '正在显示导览，可以说“跳过导览”。':'可导入本地文件。NDEx 和示例网络需要联网。']
    };
  },
  undo:()=>window.bpCy?.undoLastEdit(),
  setDark:dark=>window.bpCy?.setMode(dark?'dark':'light'),
  commands(){
    const cy=window.bpCy;
    const available=buttons.flatMap(([id,label])=>{
      const el=document.querySelector<HTMLElement>('[data-testid="'+id+'"]');
      return el && !el.matches(':disabled,[aria-disabled=true]') ? [{id,label,run:()=>el.click()}] : [];
    });
    return [
      {id:'import-network',label:'导入本机网络文件',agent:!!window.bpCyFiles,run:chooseNetwork},
      ...(cy?.summary && cy.ready && !cy.running ? [
        {id:'degree-hubs',label:'分析节点度数并选中度数最高的节点',run:hubs},
        {id:'expand-neighbors',label:'扩展选择到一阶邻居',agent:cy.selected.length>0,run:cy.expand},
        {id:'clear-selection',label:'取消节点选择',agent:cy.selected.length>0,run:()=>cy.select([])},
        ...Object.entries({circle:'圆形布局',grid:'网格布局',concentric:'同心圆布局'}).map(([name,label])=>({
          id:'layout-'+name,label,agent:window.bpCyLayout?.id===cy.active,
          async run(){
            const layout=window.bpCyLayout;
            if(layout?.id!==cy.active)return '当前视图无法应用该布局。';
            await layout.apply(name);
            await frame();await frame();
            return '已应用'+label+'。';
          }
        })),
        ...['svg','png'].map(format=>({id:'export-'+format,label:'导出网络图 '+format.toUpperCase(),run:()=>cy.exportFigure(format)})),
      ] : []),
      ...(['open','image','table'] as const).filter(id=>id==='open'||!!cy?.summary).map(id=>({
        id,label:{open:'打开文件',image:'导出网络图像',table:'导出表格'}[id],agent:!!window.bpCyFiles,run(){
          if(!window.bpCyFiles) return '请等网络工具载入。';
          window.bpCyFiles[id]();
        }
      })),
      ...available,
      ...(cy?.redo?[{id:'redo',label:'重做',run:()=>cy.redoLastEdit()}]:[])
    ];
  }
});
window.addEventListener('bp-cy-state',link.update);
