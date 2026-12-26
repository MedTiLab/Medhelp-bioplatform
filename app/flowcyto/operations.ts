// Expose FlowCyto's store and workers to the frame. No selectors, event arrays,
// file paths or callbacks cross the wire.
import { z } from 'zod/v4';
import {
  buildCompensationMatrix, defaultTransformForChannel, GateNodeSchema,
  inverseTransformValue, type GateNode, type TransformSpec,
} from '@flowcyto/cyto-core';
import { isValidTransform } from '@flowcyto/web/components/GateInspector';
import { isGateCompatible } from '@flowcyto/web/components/plots/CytoPlot';
import { isGateDragging } from '@flowcyto/web/components/plots/GateOverlay';
import { num, save } from '@flowcyto/web/components/UI';
import { run } from '@flowcyto/web/store/compute';
import { linked, mergeGates, partition } from '@flowcyto/web/store/gates';
import type { Layout, View } from '@flowcyto/web/store/model';
import { getState, uniqueId, update } from '@flowcyto/web/store/windowManager';
import type { useStudio } from '@flowcyto/web/store/workspaceStore';
import type { Reply, ToolOperation } from '../shared/bridge';
import { savePng } from './png';
import {flowMethods as operations, plot, select, gate, compensation, makeFigure, exportFigure, noParameters, transform} from './operationSchemas';

type Studio = ReturnType<typeof useStudio> & { evaluating?: boolean };
type Current = () => Studio;
const stale = '页面或可用操作已经变化，请重新发送指令。';
function parse<T extends z.ZodType>(schema:T, args:unknown): z.output<T> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path.join('.');
    throw Error((field ? field+' ' : '')+'参数无效，请核对字段、类型和取值。');
  }
  return parsed.data;
}

const ready = (s:Studio) => !s.busy && !s.evaluating && !!s.ev && !s.syncError && !isGateDragging();
const extent = (t:TransformSpec) => [inverseTransformValue(0,t), inverseTransformValue(1,t)];
function inspect(s:Studio) {
  const { data, study, gateId, gate, view, qc, sample } = s;
  const ev = ready(s) ? s.ev : undefined;
  const comp = study.comp ?? s.disabledComp;
  const embedded = sample.raw.spillover;
  const proposal = s.dialog === 'ai' ? s.proposal : undefined;
  const parent = !s.drilled && isGateCompatible(data,gate,view) ? gate.parentId ?? 'root' : gateId;
  const children = new Map<string,string[]>();
  for (const g of s.gates) {
    const id=g.parentId ?? 'root';
    if (!children.has(id)) children.set(id,[]);
    children.get(id)!.push(g.id);
  }
  // Never return references to mutable workspace objects. Preserve open bounds
  // on imported gates, which JSON.stringify would otherwise turn into null.
  return JSON.parse(JSON.stringify({
    documentId:getState().documentId, tab:s.tab, dialog:s.dialog, busy:!ready(s), sampleIndex:s.index,
    samples:study.samples.map(({name,data,role,gates},index) => ({
      index,name,role,eventCount:data.eventCount,gateCount:gates.length,
    })),
    modality:data.modality, channels:data.channels.map(({index,name,stain,label,range}) => ({index,name,stain,label,range})),
    plot:{...view,xRange:extent(view.tx),yRange:extent(view.ty),colormap:s.lut,parentId:parent,drilled:s.drilled},
    qc:{passed:qc.passed,goodEvents:qc.goodEvents,flaggedBins:qc.flaggedBinCount,exclude:s.exclude},
    gateId, rootCount:ev?.counts.get('root'), rootChildren:children.get('root') ?? [],
    gates:s.gates.map(g=>({...g,parentId:g.parentId ?? 'root',children:children.get(g.id) ?? [],
      count:ev?.counts.get(g.id),parentCount:ev?.counts.get(g.parentId ?? 'root')})),
    compensation:{
      enabled:!!study.comp, appliedToSample:!!study.comp && data!==sample.raw,
      channels:comp?.channels ?? embedded?.channels, matrix:comp?.spillover ?? embedded?.matrix,
      conditionNumber:comp?.conditionNumber, source:study.comp?'active':comp?'disabled':embedded?'embedded':'none',
    },
    unmixing:study.model && {method:study.model.method,includeAutofluorescence:study.model.includeAutofluorescence},
    proposals:proposal?.proposals, check:proposal?.check, layout:study.layout,
  }, (_key,v) => typeof v==='number' && !Number.isFinite(v) ? String(v) : v)) as Record<string,unknown>;
}

// Recheck immutable store identities after every asynchronous worker pass.
function unchanged(s:Studio, current:Current) {
  const next = current();
  if (getState().study!==s.study || next.study!==s.study || next.index!==s.index || next.gateId!==s.gateId ||
      next.view!==s.view || next.exclude!==s.exclude || next.dialog!==s.dialog || next.proposal!==s.proposal ||
      next.lut!==s.lut || next.tab!==s.tab || !ready(next) || window.frameElement?.hasAttribute('inert')) throw Error(stale);
}

async function settled(current:Current, match:(s:Studio)=>boolean) {
  const limit = performance.now()+30000;
  do {
    await new Promise(resolve=>setTimeout(resolve,20));
    const s = current();
    if (s.syncError || window.frameElement?.hasAttribute('inert')) throw Error(stale);
    if (ready(s) && match(s)) return s;
    if (!s.busy && !s.evaluating && s.noticeTone==='error') throw Error(s.notice);
  } while (performance.now()<limit);
  throw Error('未能核实流式工作区的变化，请查看当前页面。');
}

function channel(s:Studio,name:string) {
  const found=s.data.channels.filter(c=>c.name===name);
  if (found.length!==1) throw Error('通道不存在或名称重复，请使用当前样本中的通道原名。');
  return found[0];
}
function axis(s:Studio,key:'x'|'y',name:string,spec?:z.infer<typeof transform>):TransformSpec {
  const c=channel(s,name);
  if (!spec) return s.view[key]===name ? s.view[key==='x'?'tx':'ty'] : defaultTransformForChannel(c,s.data.modality);
  // Match AxisScale's defaults. The engine validates the resulting transform.
  const range = Number.isFinite(c.range) && c.range>0 ? c.range : 262144;
  const defaults = {
    linear:{min:0,max:range}, log10:{minDecade:0,maxDecade:Math.max(1, Number(Math.log10(range).toFixed(2)))},
    logicle:{W:0.5,T:range,M:4.5,A:0}, arcsinh:{cofactor:5,min:-5,max:range},
  };
  const t={...defaults[spec.type],...spec} as TransformSpec;
  if (!isValidTransform(t) || !extent(t).every(Number.isFinite)) throw Error('坐标变换或范围无效。');
  return t;
}

async function setPlot(s:Studio,current:Current,args:object) {
  const p=parse(plot,args);
  if (!Object.keys(p).length) throw Error('请指定通道、变换、图类型或配色。');
  const {x=s.view.x,y=s.view.y,type=s.view.type,colormap=s.lut}=p;
  if (x===y && type!=='histogram' && type!=='ridge') throw Error('二维图需要两个不同的通道。');
  const v:View={x,y,type,tx:axis(s,'x',x,p.tx),ty:axis(s,'y',y,p.ty)};
  s.setView(v);
  if (colormap!==s.lut) s.setLut(colormap);
  s.setTab('canvas');
  const after=await settled(current,a=>a.view===v && a.lut===colormap && a.tab==='canvas');
  const types={density:'密度图',dot:'散点图',contour:'等高线图',zebra:'斑马图',histogram:'直方图',ridge:'山脊图'};
  const axes=type==='histogram'||type==='ridge'?after.view.x:after.view.x+' × '+after.view.y;
  return '主图已更新。'+axes+' · '+types[after.view.type]+' · '+after.lut;
}

function requireGate(gates:GateNode[],id:string) {
  if (id!=='root' && !gates.some(g=>g.id===id)) throw Error('这个样本中没有指定的门。');
}
async function focus(s:Studio,current:Current,args:object) {
  const p=parse(select,args);
  if (p.sample===undefined && !p.sampleName && !p.gateId && !p.gateName) throw Error('请指定样本或群体。');
  if(p.sampleName&&p.sample!==undefined || p.gateName&&p.gateId)throw Error('名称和编号请只给其中一个。');
  const unique=(items:{name:string}[],name:string)=>{
    const found=items.filter(item=>item.name===name);
    if(found.length!==1)throw Error('未找到唯一的“'+name+'”，请核对名称或用编号选择。');
    return items.indexOf(found[0]);
  };
  const index=p.sampleName?unique(s.study.samples,p.sampleName):p.sample??s.index;
  const sample=s.study.samples[index];
  if (!sample) throw Error('样本编号不存在。');
  const id=p.gateName?sample.gates[unique(sample.gates,p.gateName)].id:p.gateId??'root';
  requireGate(sample.gates,id);
  if (index!==s.index) {
    s.change(s.study,index);
    s=await settled(current,a=>a.index===index);
    if (s.sample!==sample) throw Error(stale);
  }
  s.select(id);
  s.setTab('canvas');
  const after=await settled(current,a=>a.sample===sample && a.gateId===id && a.tab==='canvas');
  return after.sample.name+' · '+(after.gate?.name ?? '全部事件')+' · '+num(after.count(id))+' 个事件。';
}

type Point = [number,number];
function checkPolygon(points:Point[]) {
  const cross = (a:Point,b:Point,c:Point) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const between = (a:Point,b:Point,p:Point) => p.every((v,k)=>v>=Math.min(a[k],b[k]) && v<=Math.max(a[k],b[k]));
  const size=points.length;
  if (new Set(points.map(p=>p.join(','))).size!==size || points.every(p=>cross(points[0],points[1],p)===0))
    throw Error('多边形需要至少三个不同且不共线的顶点。');
  for (let i=0;i<size;i++) for (let j=i+2;j<size;j++) {
    if (i===0 && j===size-1) continue;
    const a=points[i], b=points[i+1], c=points[j], d=points[(j+1)%size];
    const ac=cross(a,b,c),ad=cross(a,b,d),ca=cross(c,d,a),cb=cross(c,d,b);
    if ((ac*ad<0 && ca*cb<0) || (!ac && between(a,b,c)) || (!ad && between(a,b,d)) ||
        (!ca && between(c,d,a)) || (!cb && between(c,d,b))) throw Error('多边形不能自交。');
  }
}
function gateNode(s:Studio,args:object) {
  const p=parse(gate,args);
  const fields={
    rectangle:['xMin','xMax','yMin','yMax'], range:['min','max'], polygon:['vertices'],
    ellipse:['cx','cy','rx','ry'], quadrant:['cx','cy'],
  }[p.type];
  const allowed=['name','type','parentId','space','x',...fields];
  if (p.type!=='range') allowed.push('y');
  if (p.type==='ellipse') allowed.push('angleRad');
  if (Object.keys(p).some(key=>!allowed.includes(key)) || fields.some(key=>p[key as keyof typeof p]===undefined))
    throw Error('门的形状和参数不匹配。需要 '+fields.join('、')+'。');
  const {name,type,parentId=s.gateId,space='display',x=s.view.x,y=s.view.y,...shape}=p;
  requireGate(s.gates,parentId);
  if (type!=='range' && x===y) throw Error('二维门需要两个不同的通道。');
  if (space==='display') {
    const coords=shape.vertices?.flat() ?? Object.entries(shape).filter(([key])=>key!=='angleRad').map(([,value])=>Number(value));
    if (coords.some(v=>v<0 || v>1)) throw Error('图上坐标应在 0 到 1 之间。使用数据值时请指定 raw。');
  }
  const node=GateNodeSchema.parse({
    id:'gate_'+uniqueId(),name,type,parentId:parentId==='root'?null:parentId,coordinateSpace:space,
    xChannel:x,xTransform:axis(s,'x',x),
    ...(type==='range'?{}:{yChannel:y,yTransform:axis(s,'y',y)}),region:'Q2',angleRad:0,...shape,
  });
  if ((node.type==='range' && node.min>=node.max) ||
      (node.type==='rectangle' && (node.xMin>=node.xMax || node.yMin>=node.yMax)))
    throw Error('门的下限必须小于上限。');
  if (node.type==='polygon') checkPolygon(node.vertices);
  if (node.type==='quadrant' && s.gates.some(g=>linked(g,node))) throw Error('该父群和坐标轴上已有四象限门。');
  return node;
}
async function addGate(s:Studio,current:Current,args:object) {
  const node=gateNode(s,args);
  const nodes=node.type==='quadrant'
    ? partition(node).map(g=>({...g,name:node.name+' '+g.region})) : [node];
  const merged=[...s.gates,...nodes];
  await run('validate',s.data,merged,s.study.workspace.transforms);
  unchanged(s,current);
  if (node.type==='quadrant') {
    s.commit(merged);
    s.select(nodes[1].id,merged);
  } else s.add(node);
  s.setTab('canvas');
  const after=await settled(current,a=>nodes.every(g=>a.ev?.counts.has(g.id)) && a.tab==='canvas');
  return '已添加'+nodes.map(g=>'“'+g.name+'” · '+num(after.count(g.id))+' 个事件').join('，')+'。';
}

async function suggest(s:Studio,current:Current) {
  await s.propose();
  const after=await settled(current,a=>a.dialog==='ai' && !!a.proposal && a.proposal!==s.proposal);
  if (after.study!==s.study || after.index!==s.index || after.exclude!==s.exclude) throw Error(stale);
  const list=after.proposal!.proposals;
  return list.length ? '已生成 '+list.length+' 项建议，请核对后再应用。\n'+
    list.map(p=>p.gate.name+' · 预计 '+num(p.estimatedCount)+' 个事件').join('\n') : '没有匹配当前通道的建议。';
}
async function applyGates(s:Studio,current:Current) {
  const items=s.proposal?.proposals;
  if (s.dialog!=='ai' || !items?.length) throw Error('请先生成并核对自动设门建议。');
  const merged=mergeGates(s.gates, items.map(p=>p.gate));
  await run('validate',s.data,merged,s.study.workspace.transforms);
  unchanged(s,current);
  s.commit(merged);
  s.select(s.gateId,merged);
  s.setDialog(null);
  s.setTab('canvas');
  const after=await settled(current,a=>a.gates===merged && !a.dialog && a.tab==='canvas');
  return '已应用 '+items.length+' 项建议，当前样本共 '+after.gates.length+' 个门。';
}

async function correct(s:Studio,current:Current,args:object) {
  const {enabled,channels,matrix}=parse(compensation,args);
  if (s.study.model || s.data.modality==='cytof') throw Error('当前数据不适用常规补偿。');
  if (!!channels!==!!matrix || (matrix && !enabled)) throw Error('请在开启补偿时同时提供通道和矩阵。');
  if (!matrix && enabled===!!s.study.comp) return enabled?'已启用补偿。':'补偿已关闭。';
  let comp=s.disabledComp;
  if (channels && matrix) {
    if (new Set(channels).size!==channels.length || channels.some(name=>!s.sample.raw.channels.some(c=>c.name===name)))
      throw Error('补偿通道重复或不在当前原始数据中。');
    if (matrix.length!==channels.length || matrix.some((row,i)=>row.length!==channels.length || row[i]!==1))
      throw Error('溢漏矩阵必须与通道数一致，主对角线为 1。');
    comp=buildCompensationMatrix({channels,matrix});
  } else if (enabled && !comp && s.sample.raw.spillover) comp=buildCompensationMatrix(s.sample.raw.spillover);
  if (enabled && (!comp || !Number.isFinite(comp.conditionNumber))) throw Error('没有可用的补偿矩阵。');
  const study=await run('correct',s.study,enabled?comp!:'raw');
  unchanged(s,current);
  if (!!study.comp!==enabled || (enabled && JSON.stringify(study.comp?.spillover)!==JSON.stringify(comp?.spillover)))
    throw Error('未能核实补偿矩阵。');
  if (!update({study,disabledComp:enabled?undefined:s.study.comp,dirty:true})) throw Error(stale);
  const after=await settled(current,a=>a.study===study && !!a.study.comp===enabled);
  return (enabled?'已启用补偿。':'已关闭补偿。')+'已从原始信号重算 '+after.study.samples.length+' 个样本。';
}

async function make(s:Studio,current:Current,args:object) {
  const {mode='pair',marker=s.view.x,dark=false}=parse(makeFigure,args);
  channel(s,marker);
  const {view}=s;
  const type=view.type==='zebra'||view.type==='contour'?view.type:'density';
  if (mode!=='histogram' && view.x===view.y) throw Error('请先选择两个不同的坐标轴。');
  const layout:Layout={marker,view:{...view,type},dark,overlay:false,
    panels:(mode==='pair'?[false,true]:[mode==='histogram']).map(histogram=>({sample:s.index,gateId:s.gateId,title:'',histogram}))};
  const {images}=await run('figure',s.study.samples,layout,s.exclude,'preview',{widthMm:180,colormap:s.lut,cols:layout.panels.length});
  unchanged(s,current);
  if (images?.length!==layout.panels.length) throw Error('组图预览未生成。');
  s.setLayout(layout);
  s.setTab('layout');
  const after=await settled(current,a=>a.study.layout===layout && a.tab==='layout');
  return '已生成组图，共 '+after.study.layout!.panels.length+' 个面板。';
}
async function download(s:Studio,current:Current,args:object) {
  const {format,widthMm=180}=parse(exportFigure,args);
  const {layout,samples}=s.study;
  if (!layout?.panels.length) throw Error('请先生成组图。');
  for (const panel of layout.panels) {
    const sample=samples[panel.sample];
    if (!sample) throw Error('组图中的样本已经变化，请重新生成组图。');
    requireGate(sample.gates,panel.gateId);
  }
  const {file}=await run('figure',samples,layout,s.exclude,format==='png'?'svg':format,
    {widthMm,colormap:s.lut,cols:layout.panels.length===1?1:2});
  if (!file) throw Error('组图未生成。');
  unchanged(s,current);
  const saved=format==='png'
    ? await savePng(String(file),widthMm,layout.dark,()=>unchanged(s,current))
    : await save('figure.'+format,file,format==='svg'?'image/svg+xml':'application/pdf');
  return saved.status==='cancelled'?'已取消。':(saved.status==='saved'?'已保存 ':'已请求导出 ')+saved.name+'。';
}

export function flowOperations(current:Current) {
  let running=false;
  async function perform(name:string,args:Record<string,unknown>) {
    const s=current();
    unchanged(s,current);
    if (s.dialog && !(s.dialog==='ai' && name==='flow_apply_gates')) throw Error('请先处理流式页面中的对话框。');
    switch(name) {
      case 'flow_set_plot': return setPlot(s,current,args);
      case 'flow_select': return focus(s,current,args);
      case 'flow_add_gate': return addGate(s,current,args);
      case 'flow_propose_gates': parse(noParameters,args); return suggest(s,current);
      case 'flow_apply_gates': parse(noParameters,args); return applyGates(s,current);
      case 'flow_compensation': return correct(s,current,args);
      case 'flow_make_figure': return make(s,current,args);
      case 'flow_export_figure': return download(s,current,args);
      default: throw Error('没有这个流式操作。');
    }
  }
  return {
    operations:()=>operations,
    inspect:()=>inspect(current()),
    async invoke(name:string,args:Record<string,unknown>):Promise<Reply> {
      if (running) throw Error('流式工作区还有操作未完成。');
      running=true;
      try { return {text:await perform(name,args)}; }
      finally { running=false; }
    },
  };
}
