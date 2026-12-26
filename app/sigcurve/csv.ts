import {csv} from './operationSchemas';
// Keep SigCurve's own delimiter, number, table detection and plot defaults.
// The validated import is appended as a single undoable editor transaction.
import {z} from 'zod/v4';
import {DataTableSchema, PlotSpecSchema, type AnalysisNode, type DataTable, type PlotSpec} from '@sigcurve/stat-core';
import {exportSceneToPng, parseCsvGrid, parseLocaleNumber} from '@sigcurve/stat-data';
import {createStarterPlotForTable, previewImportFile} from '@sigcurve/web/store/importers';
import {buildResolvedPlotScene} from '@sigcurve/web/store/plotScene';
import type {useStudio} from '@sigcurve/web/store/workspaceStore';

type Studio=ReturnType<typeof useStudio>;
export function addCsvPlot(s:Studio,{table:text,name,chart}:z.infer<typeof csv>) {
  const {headers,rows,decimalSeparator}=parseCsvGrid(text,{hasHeader:true,trimCells:false});
  if (!rows.length||!headers.length||rows.some(row=>row.length!==headers.length))
    throw Error('第一行应为列名。其余行应包含数值，列数须一致。');
  if (new Set(headers).size!==headers.length)throw Error('列名重复，请先区分各列。');
  const preview=previewImportFile('Data.csv',text);
  const source=preview.tables[0];
  if (preview.detectedFormat!=='csv'||!source||source.kind!=='xy'&&source.kind!=='column')
    throw Error('请使用普通 CSV 或制表符分隔的数值表。仪器文件请通过原版导入预览打开。');
  let label=name??'Data';
  if (name&&s.workspace.tables.some(t=>t.name===name))throw Error('已有同名表。请换一个名称。');
  if (!name)for(let i=2;s.workspace.tables.some(t=>t.name===label);i++)label='Data '+i;

  // The native preview interprets malformed numeric cells as missing. Reject
  // ambiguous input before committing, rather than silently changing a value.
  const missing=/^(?:na|n\/a|nan|null|nd|undetermined|ovrflw|-|--)?$/i;
  const labels=headers.length>=2&&rows.every(([key])=>!missing.test(key.trim())&&parseLocaleNumber(key,decimalSeparator)===null);
  if (labels&&chart&&chart!=='bar')throw Error('首列为分类标签。请使用柱状图，或为当前图形提供纯数值表。');
  const values=headers.slice(labels?1:0).map((_,i)=>rows.map((row,r)=>{
    const c=labels?i+1:i;
    const raw=row[c].trim();
    const value=parseLocaleNumber(raw,decimalSeparator);
    if (value===null&&!missing.test(raw))
      throw Error('数据第 '+(r+1)+' 行第 '+(c+1)+' 列不是有效数值。');
    return value;
  }));
  if (values.some(col=>!col.some(n=>n!==null)))throw Error('每列至少需要一个有效数值。');
  const xy=chart==='line'||chart==='scatter'||(!chart&&source.kind==='xy');
  if ((xy||chart==='heatmap')&&headers.length<2)throw Error('当前图形至少需要两列数据。');
  const base={id:source.id,name:label,exclusions:[]};
  const data:DataTable=labels?{
    ...base,kind:'grouped',rowFactorName:headers[0],rowLabels:rows.map(row=>row[0]),yTitle:'Value',
    subcolumnFormat:'replicates',subcolumnCount:1,
    groups:headers.slice(1).map((name,i)=>({id:'grp-'+(i+1),name,subcolumns:[values[i]]})),
  }:xy?{
    ...base,kind:'xy',xTitle:headers[0],xFormat:'numbers',xValues:values[0],yTitle:'Response',
    subcolumnFormat:'replicates',subcolumnCount:1,
    series:headers.slice(1).map((name,i)=>({id:'series-'+(i+1),name,subcolumns:[values[i+1]]})),
  }:{
    ...base,kind:'column',yTitle:'Value',
    columns:headers.map((name,i)=>({id:'col-'+(i+1),name,values:values[i]})),
  };
  const plot=createStarterPlotForTable(data,s.workspace.plots.length);
  let analysis:AnalysisNode|undefined;
  if (labels)plot.representation='bar_only';
  else if (chart==='bar')plot.representation='bar_points_sd';
  if (chart==='line'&&data.kind==='xy')
    plot.seriesStyles=data.series.map(series=>({seriesId:series.id,lineStyle:'solid'}));
  if (chart==='heatmap') {
    analysis={id:'an-'+crypto.randomUUID(),sourceId:data.id,name:'Pearson · '+label,enabled:true,spec:{kind:'correlation',method:'pearson'}};
    plot.kind='heatmap';
    plot.analysisIds=[analysis.id];
  }
  DataTableSchema.parse(data);
  PlotSpecSchema.parse(plot);
  s.commitWorkspace(prev=>({...prev,tables:[...prev.tables,data],plots:[...prev.plots,plot],
    analyses:analysis?[...prev.analyses,analysis]:prev.analyses}),
    {action:'create_plot',targetId:plot.id,summary:'Imported table and created graph "'+plot.name+'"'},[data.id]);
  s.setSelection('graphs',plot.id);
  return {data,plot,analysis};
}

// A native scene export does not depend on the active browser tab being painted.
export function chartPreview(s:Studio,plot:PlotSpec) {
  const scene=buildResolvedPlotScene(plot,s.workspace,s.snapshot,s.resolvedTables);
  if (!scene)throw Error('统计图尚未生成，请核对当前工作区。');
  const bytes=exportSceneToPng(scene,{dpi:180,maxDimensionPx:1024});
  let raw='';
  for (let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return 'data:image/png;base64,'+btoa(raw);
}
