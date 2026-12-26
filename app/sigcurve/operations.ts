// Structured access to the same tables, analyses, charts and undo stack as the editor.
import {z} from 'zod/v4';
import {
  DataTableSchema, PlotSpecSchema, generateMethodsParagraph,
  type AnalysisNode, type DataTable, type PlotSpec,
} from '@sigcurve/stat-core';
import {buildGridColumns, getRawCellValue, setRawCellValue, type GridColumnDescriptor} from '@sigcurve/web/components/DataGrid';
import {listSelectableColumns} from '@sigcurve/web/components/modals/AnalyzeAndTableModals';
import {createStarterPlotForTable} from '@sigcurve/web/store/importers';
import {createBlankTable, resolveStudioContextTargets, type useStudio} from '@sigcurve/web/store/workspaceStore';
import type {Reply, ToolApi, ToolOperation} from '../shared/bridge';
import {analysisSpec, availableMethods, compactResult, resultText} from './analysis';
import {addCsvPlot, chartPreview} from './csv';
import {makePlot,updatePlot} from './plotMethods';
import {analyze,append,cell,create,csv,edit,operations,read,readData,results,selection,selectTable} from './operationSchemas';

type Studio=ReturnType<typeof useStudio>;
type Latest=()=>Studio;
function parse<T>(schema:z.ZodType<T>,args:unknown):T {
  const parsed=schema.safeParse(args);
  if (!parsed.success) {
    const first=parsed.error.issues[0];
    throw Error('参数不符合要求，请检查'+(first.path.join('.')||'输入字段')+'。');
  }
  return parsed.data;
}

function locate<T extends {id:string;name:string}>(items:T[],key:string):T {
  const hits=items.filter(item=>item.id===key||item.name===key);
  if (hits.length!==1) throw Error(hits.length?'名称重复，请指定唯一的 ID。':'没有找到指定的项目。');
  return hits[0];
}

function view(t:DataTable,start=1,count=5,limit=16) {
  const {columns,rowCount}=buildGridColumns(t);
  if (start>Math.max(1,rowCount)) throw Error('起始行超出当前表。');
  const selected=columns.slice(0,limit);
  const rows=Array.from({length:Math.min(count,rowCount-start+1)},(_,i)=>selected.map(c=>getRawCellValue(t,c,start-1+i)));
  return {name:t.name,id:t.id,kind:t.kind,rowCount,columnCount:columns.length,
    columns:selected.map(c=>c.groupTitle),subcolumns:selected.map(c=>c.subTitle),start,rows,
    analysisColumns:listSelectableColumns(t,'correlation').slice(0,64).map(c=>c.name),
    exclusions:t.exclusions.filter(e=>e.active).slice(0,16).map(e=>e.cellRef),
    ...(columns.length>limit||rows.length<rowCount?{truncated:true}:{})};
}

function report(s:Studio,node:AnalysisNode,limit=8) {
  const result=s.snapshotFresh?s.snapshot.results[node.id]:undefined;
  if (!result) return;
  const table=s.resolvedTables[node.sourceId]??s.workspace.tables.find(t=>t.id===node.sourceId);
  return {result:compactResult(result,limit),methods:generateMethodsParagraph(node,result,{table})};
}

function plotSummary({id,name,title,sourceId,kind,analysisIds,representation}:PlotSpec) {
  return {id,name,title,sourceId,kind,analysisIds,representation};
}

function readTable(s:Studio,t:DataTable):Reply {
  const table=view(t,1,5000,64);
  const plots=s.workspace.plots.filter(p=>p.sourceId===t.id).map(plotSummary);
  const analyses=s.workspace.analyses.filter(n=>n.sourceId===t.id)
    .map(n=>({id:n.id,name:n.name,enabled:n.enabled,spec:n.spec,...report(s,n,64)}));
  return {
    text:'“'+t.name+'”有 '+table.rowCount+' 行，'+table.columnCount+' 列，'+analyses.length+' 项分析，'+plots.length+' 张图。'+
      (table.truncated?'只返回前 '+table.rows.length+' 行、前 '+table.columns.length+' 列。':''),
    details:JSON.parse(JSON.stringify({table,analyses,plots})),
  };
}

function inspect(s:Studio,revision:number) {
  const {table,linkedPlot:p,linkedAnalysis:a}=resolveStudioContextTargets(s);
  const {tables,plots,analyses}=s.workspace;
  const item=({name,id}:{name:string;id:string})=>({name,id});
  // Do not pass live store objects across the iframe boundary.
  return JSON.parse(JSON.stringify({revision,section:s.section,activeId:s.activeId,modal:s.activeModal,computing:s.computing,
    tableCount:tables.length,plotCount:plots.length,analysisCount:analyses.length,
    ...(s.selectedElement?{selectedElement:s.selectedElement.kind}:{}),
    tables:tables.slice(0,32).map(t=>({...item(t),kind:t.kind})),table:table&&view(table),
    availableMethods:table?availableMethods(table):[],
    analyses:analyses.slice(-32).map(n=>({...item(n),sourceId:n.sourceId,kind:n.spec.kind})),
    analysis:a&&{...item(a),sourceId:a.sourceId,spec:a.spec},...(a&&report(s,a,4)),
    plots:plots.slice(-32).map(n=>({...item(n),sourceId:n.sourceId,kind:n.kind})),
    plot:p&&{...item(p),title:p.title,sourceId:p.sourceId,analysisIds:p.analysisIds,kind:p.kind,
      representation:p.representation,errorBar:p.errorBar,palette:p.palette,legend:p.legend.visible,
      widthMm:p.widthMm,heightMm:p.heightMm,xTitle:p.xAxis.title,yTitle:p.yAxis.title,xScale:p.xAxis.scale,yScale:p.yAxis.scale,
      showConfidenceBands:p.showConfidenceBands,autoBrackets:p.autoBrackets}}));
}

type Value=z.infer<typeof cell>;
function put(t:DataTable,c:GridColumnDescriptor,row:number,value:Value) {
  if (c.isText!==(typeof value==='string')) throw Error(c.isText?'行名或文本列需要文字。':'数值列只能填数字或 null。');
  if (typeof value==='number') {
    if (t.kind==='contingency'&&(!Number.isSafeInteger(value)||value<0))throw Error('计数必须是非负整数。');
    if (t.kind==='survival'&&(value<0||c.isStatus&&value!==0&&value!==1))throw Error('时间须非负，事件须为 0 或 1。');
  }
  const next=setRawCellValue(t,c,row,value===null?'':String(value));
  if (next.parseError||getRawCellValue(next.table,c,row)!==value)throw Error('该单元格无法准确保存输入值。');
  return next.table;
}

function addRows(table:DataTable,values:Value[][],start:number) {
  const {columns}=buildGridColumns(table);
  if (values.some(row=>row.length!==columns.length)) throw Error('每行应填 '+columns.length+' 列，空值请用 null。');
  let next=table;
  values.forEach((row,i)=>row.forEach((value,j)=>{next=put(next,columns[j],start+i,value);}));
  return next;
}

function newTable({name,kind='column',columns,rows,replicates=1}:z.infer<typeof create>):DataTable {
  if (new Set(columns).size!==columns.length) throw Error('列名重复。请为不同组使用不同名称。');
  if (!['xy','grouped','nested'].includes(kind)&&replicates!==1) throw Error('只有 XY、分组表和嵌套表支持重复列。');
  const t=createBlankTable(kind,name,{replicateCount:replicates});
  const groups=(keys:string[])=>keys.map((name,i)=>({name,id:'group-'+i,subcolumns:Array.from({length:replicates},()=>[] as (number|null)[])}));
  let empty:DataTable;
  switch(t.kind){
    case 'column':
      empty={...t,columns:columns.map((name,i)=>({name,id:'col-'+i,values:[]}))};
      break;
    case 'multiple_variables':
      empty={...t,columns:columns.map((name,i)=>({name,id:'var-'+i,kind:'numeric' as const,values:[]}))};
      break;
    case 'xy':
      empty={...t,xTitle:columns[0],xValues:[],series:groups(columns.slice(1))};
      break;
    case 'grouped':
      empty={...t,rowFactorName:columns[0],rowLabels:[],groups:groups(columns.slice(1))};
      break;
    case 'nested':
      empty={...t,groups:columns.map((name,i)=>({name,id:'group-'+i,
        replicates:Array.from({length:replicates},(_,j)=>({id:'rep-'+i+'-'+j,name:'Rep '+(j+1),values:[]}))}))};
      break;
    case 'contingency':
      empty={...t,rowFactorName:columns[0],rowLabels:[],columns:columns.slice(1).map((name,i)=>({name,id:'col-'+i,counts:[]}))};
      break;
    case 'survival':
      empty={...t,arms:columns.map((name,i)=>({name,id:'arm-'+i,times:[],status:[]}))};
      break;
    default: throw Error('不支持此类新表。');
  }
  if (['xy','grouped','contingency'].includes(kind)&&columns.length<2) throw Error('请至少提供两列。');
  return DataTableSchema.parse(JSON.parse(JSON.stringify(addRows(empty,rows,0))));
}

type Style=z.infer<typeof updatePlot>;
function style(p:PlotSpec,{plot,title,xTitle,yTitle,xScale,yScale,legend,...rest}:Style):PlotSpec {
  if (rest.representation&&p.kind!=='column'&&p.kind!=='grouped') throw Error('只有列图和分组图可以切换此类样式。');
  const next:PlotSpec={...p,...rest,xAxis:{...p.xAxis},yAxis:{...p.yAxis},legend:{...p.legend}};
  if (title!==undefined)next.title=title;
  if (xTitle!==undefined)next.xAxis.title=xTitle;
  if (yTitle!==undefined)next.yAxis.title=yTitle;
  if (xScale)next.xAxis.scale=xScale;
  if (yScale)next.yAxis.scale=yScale;
  if (legend!==undefined)next.legend.visible=legend;
  if (rest.widthMm||rest.heightMm)next.journalPreset='custom';
  if (!rest.errorBar&&rest.representation) {
    if (rest.representation.endsWith('_sem'))next.errorBar='sem';
    if (rest.representation.endsWith('_sd'))next.errorBar='sd';
    if (rest.representation==='points_median_iqr')next.errorBar='iqr';
  }
  if (rest.errorBar==='sd') {
    if (next.representation==='bar_points_sem')next.representation='bar_points_sd';
    if (next.representation==='points_mean_sem'||next.representation==='points_median_iqr')next.representation='points_mean_sd';
  }
  PlotSpecSchema.parse(next);
  return next;
}

async function settled(latest:Latest,before:Studio,id:string,section:Studio['section'],changed=true) {
  const until=Date.now()+30000;
  while (Date.now()<until) {
    await new Promise(done=>setTimeout(done,20));
    const now=latest();
    if ((!changed||now.workspace!==before.workspace)&&!now.computing) {
      if (now.section!==section||now.activeId!==id)throw Error('视图已变化，请核对当前工作区。');
      if (changed&&!now.snapshotFresh)throw Error('已写入工作区，统计引擎未能刷新结果。');
      return now;
    }
  }
  throw Error('等待统计引擎超时，请检查工作区，不要重复提交。');
}

async function invoke(latest:Latest,name:string,args:Record<string,unknown>):Promise<string|Reply> {
  const s=latest();
  if (s.activeModal||s.computing)throw Error('请先关闭统计窗口或等待当前计算完成。');
  const {table,sourceId,linkedAnalysis,linkedPlot}=resolveStudioContextTargets(s);
  if (name==='stats_read_data') {
    const key=parse(readData,args).table;
    const selected=key?locate(s.workspace.tables,key):table;
    if (!selected)throw Error('请先选择要读取的数据表。');
    return readTable(s,selected);
  }
  if (name==='stats_plot_table') {
    const {data,plot,analysis}=addCsvPlot(s,parse(csv,args));
    const now=await settled(latest,s,plot.id,'graphs');
    if (now.activePlot!==plot||!now.workspace.tables.includes(data))throw Error('图表已变化，请核对。');
    if (analysis&&!now.snapshot.results[analysis.id])throw Error('已创建图表，统计引擎没有返回相关分析结果。请核对数据。');
    return {
      text:'已新建数据表“'+data.name+'”和'+(analysis?' Pearson 相关热图':'图')+'“'+plot.name+'”。',
      details:{table:view(data),plot:plotSummary(plot)},picture:chartPreview(now,plot),
    };
  }
  if (name==='stats_create_table'||name==='stats_select_table'){
    let next:DataTable;
    const isNew=name==='stats_create_table';
    if (isNew){
      const input=parse(create,args);
      if (s.workspace.tables.some(t=>t.name===input.name)) throw Error('已有同名表。请换一个名称。');
      next=newTable(input);
      s.commitWorkspace(prev=>({...prev,tables:[...prev.tables,next]}),
        {action:'create_table',targetId:next.id,summary:'Created '+next.kind+' table "'+next.name+'"'},[next.id]);
    } else next=locate(s.workspace.tables,parse(selectTable,args).table);
    s.setSelection('tables',next.id);
    const current=(await settled(latest,s,next.id,'tables',isNew)).activeTable;
    if (current!==next) throw Error('表已变化，请核对。');
    return (isNew?'已新建':'已选中')+'“'+current.name+'”。';
  }
  if (name==='stats_results'||name==='stats_methods') {
    const {analysis,format}=name==='stats_methods'?{...parse(selection,args),format:'text'}:parse(results,args);
    const node=analysis?locate(s.workspace.analyses,analysis):linkedAnalysis;
    const reportData=node&&report(s,node,24);
    if (!reportData)throw Error('当前没有可用的分析结果。');
    if (name==='stats_methods')return reportData.methods;
    return format==='json'?JSON.stringify(reportData.result):resultText(s.snapshot.results[node!.id]);
  }
  if (!table||sourceId!==table.id) throw Error('请先选择要操作的原始数据表。');
  if (name==='stats_read_rows'){
    const {start=1,count=10}=parse(read,args);
    return JSON.stringify(view(table,start,count,64));
  }
  if (name==='stats_append_rows'||name==='stats_set_cell'){
    const grid=buildGridColumns(table);
    let next:DataTable;
    if (name==='stats_append_rows') next=addRows(table,parse(append,args).rows,grid.rowCount);
    else {
      const {column,row,value}=parse(edit,args);
      if (row>grid.rowCount||column>grid.columns.length)throw Error('行或列超出当前表。');
      next=put(table,grid.columns[column-1],row-1,value);
    }
    if (!DataTableSchema.safeParse(next).success)throw Error('新的数据不符合表格格式。');
    s.updateTable(table.id,t=>{
      if (t!==table)throw Error('表已变化，请重新读取。');
      return next;
    },name==='stats_set_cell'?'Edited cell':'Appended rows');
    s.setSelection('tables',table.id);
    const current=(await settled(latest,s,table.id,'tables')).activeTable;
    if (current!==next)throw Error('表已变化，请核对。');
    return '已更新“'+current.name+'”。当前有 '+buildGridColumns(current).rowCount+' 行。';
  }
  if (name==='stats_analyze'){
    const params=parse(analyze,args);
    const spec=analysisSpec(table,params);
    const node=s.addAnalysis(table.id,params.method+' · '+table.name,spec);
    const now=await settled(latest,s,node.id,'analyses');
    const result=now.snapshot.results[node.id];
    if (!result)throw Error('已创建分析，统计引擎没有返回结果。请核对数据和方法。');
    return node.name+'\n'+resultText(result);
  }
  if (name==='stats_create_plot'||name==='stats_update_plot'){
    const isNew=name==='stats_create_plot';
    let next:PlotSpec;
    if (isNew) {
      const {name:plotName,analysis,...options}=parse(makePlot,args);
      const selected=analysis?locate(s.workspace.analyses,analysis):linkedAnalysis;
      if (selected&&selected.sourceId!==table.id)throw Error('所选分析与当前表不匹配。');
      const base=createStarterPlotForTable(table,s.workspace.plots.length);
      next=style({...base,id:'plot-'+crypto.randomUUID(),name:plotName??base.name,analysisIds:selected?[selected.id]:[]},options);
      s.commitWorkspace(prev=>({...prev,plots:[...prev.plots,next]}),
        {action:'create_plot',targetId:next.id,summary:'Created graph "'+next.name+'"'});
    } else {
      const options=parse(updatePlot,args);
      if (!Object.keys(options).some(key=>key!=='plot')) throw Error('请指定要修改的图形属性。');
      const plot=options.plot?locate(s.workspace.plots,options.plot):linkedPlot;
      if (!plot||plot.sourceId!==table.id) throw Error('当前表没有这张图。');
      next=style(plot,options);
      s.updatePlot(next.id,p=>{
        if (p!==plot) throw Error('图已变化，请重新读取。');
        return next;
      },'Updated graph "'+next.name+'"');
    }
    s.setSelection('graphs',next.id);
    const current=(await settled(latest,s,next.id,'graphs')).activePlot;
    if (current!==next)throw Error('图已变化，请核对。');
    return (isNew?'已创建':'已更新')+'“'+current.name+'”。';
  }
  throw Error('没有这个统计操作。');
}

export function statsOperations(latest:Latest,revision:()=>number):Pick<ToolApi,'operations'|'inspect'|'invoke'> {
  let running=false;
  return {
    operations:()=>latest().activeModal?[]:operations,
    inspect:()=>inspect(latest(),revision()),
    async invoke(name,args) {
      if (running)throw Error('当前统计操作尚未完成。');
      running=true;
      try{
        const reply=await invoke(latest,name,args);
        return typeof reply==='string'?{text:reply}:reply;
      }
      finally{running=false;}
    },
  };
}
