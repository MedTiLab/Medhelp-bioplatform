// These are first-party servers in reference/, not aliases for actions on a
// browser tab. Every request gets a fresh stdio session and an empty workspace.
import {existsSync} from 'node:fs';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {z} from 'zod/v4';

const root=resolve(import.meta.dirname,'../..');
const entry=join(import.meta.dirname,'nativeEntry.mjs');
const column=z.string().min(1).max(160).regex(/\S/);
const rows=z.array(z.array(z.number().finite().nullable()).min(1).max(64)).min(1).max(10000);
const table={columns:z.array(column).min(1).max(64),rows};
const pair=z.enum(['welch_t','student_t','paired_t','mann_whitney','wilcoxon_signed_rank']);
const sources={
  sigcurve:{
    identity:'sigcurve-mcp',entry:'server.ts',dependencies:['fflate','zod'],
    allowed:{
      run_descriptive:z.strictObject({...table,ciLevel:z.number().gt(0).lt(1).optional()}),
      check_assumptions:z.strictObject(table),
      run_hypothesis_test:z.strictObject({
        columns:z.array(column).length(2),rows,method:pair,
        tail:z.enum(['two_sided','greater','less']).optional(),
      }),
    }
  },
  pixelogy:{
    identity:'@pixelogy/mcp-server',entry:'stdio.ts',dependencies:['fflate','zod'],
    allowed:{
      list_fixtures:z.strictObject({}),
      sniff_format:z.strictObject({
        headerBase64:z.string().min(4).max(65536).base64(),
        filenameHint:z.string().min(1).max(200).regex(/^[^/\\\x00-\x1f]+$/).optional(),
      }),
    }
  },
};
const sourceDir=server=>join(root,'reference',server,'packages');
const depsDir=server=>join(root,'vendor','packages',server,'node_modules');
export function nativeServers(){
  if(!existsSync(entry))return [];
  return Object.keys(sources).filter(server=>{
    const {entry,dependencies}=sources[server];
    return existsSync(join(sourceDir(server),'mcp-server/src',entry))
      && dependencies.every(name=>existsSync(join(depsDir(server),name,'package.json')));
  });
}

function available(server){
  if(typeof server!=='string'||!nativeServers().includes(server))throw Error('此版本没有这个原生 MCP 服务。');
  return sources[server];
}

// Fixed executable, entry and arguments. Neither the requested tool nor its
// arguments ever enter argv, paths or the environment. No HTTP or WS bridge.
async function withServer(server,signal,execute){
  const {identity}=available(server);
  const stop=signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000);
  stop.throwIfAborted();
  const temp=await mkdtemp(join(tmpdir(),'bioplatform-stdio-'));
  const client=new Client({name:'bioplatform-native',version:'1.0.0'});
  let transport;
  try{
    const cwd=await realpath(temp);
    const args=['--permission','--max-old-space-size=384',
      ...[entry,sourceDir(server),depsDir(server),cwd].map(p=>'--allow-fs-read='+p),
      ...(server==='pixelogy'?['--allow-fs-write='+cwd]:[]),entry,server];
    transport=new StdioClientTransport({
      command:process.execPath,args,cwd,stderr:'ignore',
      env:{HOME:cwd,USERPROFILE:cwd,TEMP:cwd,TMPDIR:cwd},maxBufferSize:4194304,
    });
    stop.throwIfAborted();
    await client.connect(transport,{signal:stop});
    const peer=client.getServerVersion();
    if(peer?.name!==identity)throw Error('原生 MCP 服务标识不匹配。');
    const {tools,nextCursor}=await client.listTools({},{signal:stop});
    if(nextCursor)throw Error('原生 MCP 工具目录不完整。');
    const call=async(name,args)=>{
      if(!tools.some(t=>t.name===name))throw Error('原生服务未提供 '+name+'。');
      const result=await client.callTool({name,arguments:args},undefined,{signal:stop});
      const text=result.content.find(c=>c.type==='text')?.text;
      if(result.isError)throw Error(text?.slice(0,600)||'原生计算失败。');
      if(result.structuredContent)return result.structuredContent;
      if(!text)throw Error('原生服务没有返回数据。');
      return JSON.parse(text);
    };
    return await execute({server,scope:'isolated',version:peer.version},tools,call);
  }finally{
    await client.close().catch(()=>{});
    if(transport?.pid)await transport.close().catch(()=>{});
    await rm(temp,{recursive:true,force:true,maxRetries:3});
  }
}

export function nativeInputSchema(server,name){
  const {allowed}=available(server);
  if(!Object.hasOwn(allowed,name))throw Error('此原生工具未开放调用。');
  const {$schema,...schema}=z.toJSONSchema(allowed[name],{target:'draft-7'});
  return schema;
}

export async function listNativeTools(server,signal){
  return withServer(server,signal,(info,tools)=>({
    ...info,
    tools:tools.map(({name,description,inputSchema,annotations})=>{
      const {allowed}=sources[server];
      if(!Object.hasOwn(allowed,name))return {name,description,inputSchema,annotations,callable:false};
      return {name,description,inputSchema:nativeInputSchema(server,name),nativeInputSchema:inputSchema,annotations,callable:true};
    })
  }));
}

function checkTable({columns,rows,method}){
  if(new Set(columns).size!==columns.length)throw Error('请使用不同的列名。');
  if(rows.length*columns.length>50000||rows.some(row=>row.length!==columns.length))
    throw Error('请检查每行列数，单次最多 50000 个单元格。');
  if(columns.some((_,i)=>rows.every(row=>row[i]===null)))throw Error('每列至少需要一个数值。');
  if(method){
    if(columns.some((_,i)=>rows.filter(row=>row[i]!==null).length<2))throw Error('检验需要每组至少两个数值。');
    if(['paired_t','wilcoxon_signed_rank'].includes(method)&&rows.some(row=>row.includes(null)))
      throw Error('配对检验需要完整的成对数据。');
  }
}

// Keep the chat readable while retaining the full, unrounded response in data.
function summary(name,data){
  if(name==='list_fixtures')return data.fixtures.map(item=>item.id+' · '+item.name).join('\n');
  if(name==='sniff_format')return data.recognized?'文件格式为 '+data.format+'。':'未能识别文件格式。';
  const r=data.result;
  if(!r)throw Error('原生服务没有返回统计结果。');
  if(name==='run_descriptive')return r.groups.map(g=>
    g.groupName+' · n = '+g.n+'，均值 '+g.mean+'，标准差 '+(g.sd??'不可用')+'，中位数 '+g.median
  ).join('\n');
  if(name==='check_assumptions'){
    const rows=r.perGroup.map(g=>g.groupName+' · n = '+g.n+'，Shapiro-Wilk P = '+(g.shapiroWilk?.pValue??'不可用'));
    const levene=r.homoscedasticity?.levene;
    if(levene)rows.push('Levene P = '+(levene.pValue??'不可用'));
    return rows.join('\n');
  }
  return r.groupAName+' 与 '+r.groupBName+' · '+r.method+' ('+r.tail+')\n'+
    r.statisticName+' = '+(r.statistic??'不可用')+'，P = '+(r.pValue??'不可用');
}

export async function callNativeTool(server,name,args={},signal){
  const {allowed}=available(server);
  if(typeof name!=='string'||!Object.hasOwn(allowed,name))throw Error('此原生工具未开放调用。');
  const parsed=allowed[name].safeParse(args);
  if(!parsed.success)throw Error('请检查原生工具参数 '+parsed.error.issues[0].path.join('.')+'。');
  if(server==='sigcurve')checkTable(parsed.data);
  return withServer(server,signal,async(info,_tools,call)=>{
    let parameters=parsed.data;
    const steps=[];
    if(server==='sigcurve'){
      const {columns,rows,...options}=parameters;
      const table=await call('create_table',{
        id:'input',kind:'column',name:'Data',
        columns:columns.map((name,i)=>({id:'c'+(i+1),name,values:rows.map(row=>row[i])})),
      });
      if(!table.ok||table.tableId!=='input')throw Error('原生服务未创建临时数据表。');
      steps.push('create_table');
      parameters={sourceId:table.tableId,saveAnalysis:false,...options};
      if(name==='run_hypothesis_test')Object.assign(parameters,{kind:'two_sample_test',groupAId:'c1',groupBId:'c2'});
    }
    const data=await call(name,parameters);
    steps.push(name);
    return {...info,name,steps,data,text:summary(name,data)};
  });
}
