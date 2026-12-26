import {useEffect,useMemo,useState} from 'react';
import type {Reply,ToolApi,ToolOperation} from '../shared/bridge';

type Args=Record<string,unknown>;
interface NativeReply {
  text:string;
  data:Args;
  scope:'isolated';
  steps:string[];
  version:string;
  server:'sigcurve'|'pixelogy';
  name:string;
}

async function request<T>(body:Args,signal:AbortSignal):Promise<T>{
  const res=await fetch('/__bp/mcp/native',{
    method:'POST',credentials:'omit',redirect:'error',signal,
    headers:{'Content-Type':'application/json','X-BP-Action':'page'},body:JSON.stringify(body)
  });
  const response=await res.json();
  if(!res.ok)throw Error(response.error||'无法连接本机原生 MCP 服务。');
  return response;
}

// inspect() contains a short preview. Only stats_read_data can supply the
// complete raw table, including its active exclusions and truncation status.
async function currentTable(api:ToolApi) {
  const {details}=await api.invoke!('stats_read_data',{});
  const table=details?.table as Args|undefined;
  if(table?.kind!=='column')throw Error('原生复核只支持普通列数据表（column）。');
  const {columns,rows,exclusions,id,name,rowCount,columnCount}=table;
  if(!Array.isArray(exclusions)||exclusions.length)throw Error('当前表有排除项，无法原样复核。');
  if(table.truncated||table.start!==1||!Array.isArray(rows)||rows.length!==rowCount||
     !Array.isArray(columns)||columns.length!==columnCount||rows.some(row=>!Array.isArray(row)||row.length!==columnCount))
    throw Error('未读到完整数据表，已停止复核。');
  return {columns,rows,source:{kind:'current',id,name,rowCount,columnCount}};
}

async function invoke(api:ToolApi,name:string,args:Args,signal:AbortSignal):Promise<Reply>{
  const stats=name.startsWith('stats_native_');
  let source:Args={kind:'provided'};
  let revision:unknown;
  if(stats){
    if(('columns' in args)!==('rows' in args))throw Error('请同时提供 columns 和 rows，或都省略以使用当前表。');
    if(!('rows' in args)){
      revision=api.inspect?.().revision;
      const table=await currentTable(api);
      source=table.source;
      args={...args,columns:table.columns,rows:table.rows};
    }
  }
  const {text,data,...info}=await request<NativeReply>({op:'call',name,args},signal);
  if(source.kind==='current'&&api.inspect?.().revision!==revision)
    throw Error('复核期间表格已变化，请重新复核。');
  const title=stats?'SigCurve 原生 MCP 独立复核'+(source.kind==='current'?'“'+source.name+'”':'所提供的数据'):
    name==='image_native_list_fixtures'?'Pixelogy 原生 MCP 示例目录':'Pixelogy 原生 MCP 文件头识别';
  return {text:title+'，未改动当前项目。\n'+text,details:{...data,...info,source}};
}

// Both the assistant and the local stdio client use this same API instance.
// Do not reconnect or change the page id when the workspace state changes.
export function useNativeTools(tool:string|undefined,api:ToolApi|undefined,enabled:boolean){
  const [catalog,update]=useState<{tool:string;operations:ToolOperation[]}>();
  const workspace=enabled&&(tool==='sigcurve'||tool==='pixelogy')?tool:undefined;
  useEffect(()=>{
    if(!workspace){update(undefined);return;}
    const ctrl=new AbortController();
    const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(3000)]);
    void request<{operations:ToolOperation[]}>({op:'capabilities',tool:workspace},signal)
      .then(({operations})=>{if(!ctrl.signal.aborted)update({tool:workspace,operations});})
      .catch(()=>{if(!ctrl.signal.aborted)update({tool:workspace,operations:[]});});
    return ()=>ctrl.abort();
  },[workspace]);
  const session=useMemo(()=>new AbortController(),[api,enabled]);
  useEffect(()=>()=>session.abort(),[session]);
  return useMemo<ToolApi|undefined>(()=>{
    if(!enabled||!api?.invoke||!(tool==='sigcurve'||tool==='pixelogy'))return api;
    if(!catalog||catalog.tool!==tool)return;
    const prefix=tool==='sigcurve'?'stats_native_':'image_native_';
    const methods=catalog.operations.filter(m=>m.readOnly&&m.name.startsWith(prefix));
    if(!methods.length)return api;
    return {
      ...api,
      operations:()=>[...api.operations?.()??[],...methods],
      invoke:(...params)=>methods.some(m=>m.name===params[0])
        ?invoke(api,params[0],params[1],AbortSignal.any([session.signal,AbortSignal.timeout(22000)]))
        :api.invoke!(...params),
    };
  },[api,enabled,tool,catalog,session]);
}
