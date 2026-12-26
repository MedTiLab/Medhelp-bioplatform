import {onlineDemo} from '../shared/edition.ts';
import {pathwayMethod,type Pathway} from '../shared/pathway';
import {diagramMethod} from '../shared/diagram';
import {readContent} from './sight';
import {maxMcpServers,validateServer} from './mcpClient';
import {observe,record,toolDoc} from './observe';
import type { Reply, ToolAction, ToolApi, ToolState, ToolOperation } from '../shared/bridge';
import { defaults, endpoint, providers, protocols, type AgentSettings, validModel } from '../shared/pi';
import { SHOWN } from '../shared/tools';

export const preferenceKey = onlineDemo?'medhelp:demo-access':'bioplatform:agent';
export function preferences(): AgentSettings {
  if(onlineDemo){
    const demo:AgentSettings={...defaults,mode:'commands'};
    try {
      const access=JSON.parse(localStorage.getItem(preferenceKey)??'null')?.access;
      if(access==='read'||access==='direct')demo.access=access;
    } catch {}
    return demo;
  }
  try {
    const s=JSON.parse(localStorage.getItem(preferenceKey) ?? 'null');
    if (!s||!Object.hasOwn(providers,s.provider))return defaults;
    if (s.access==='read'||s.access==='confirm'||s.access==='direct') {
      const api=Object.hasOwn(protocols,s.api)?s.api:providers[s.provider as keyof typeof providers][2];
      const baseUrl=endpoint(s.provider,s.baseUrl,api);
      return {mode:s.mode==='commands'?'commands':'pi',provider:s.provider,api,baseUrl,
        ...(s.sharePage===true?{sharePage:true}:{}),
        ...(Array.isArray(s.servers)?{servers:s.servers.slice(0,maxMcpServers).map(validateServer)}:{}),
        model:validModel(s.model)?s.model:'',access:s.access,mcp:s.mcp===true,
        ...(['read','confirm','direct'].includes(s.mcpAccess)?{mcpAccess:s.mcpAccess}:{})};
    }
  } catch { /* Leave the assistant usable if storage is disabled. */ }
  return defaults;
}

export function validate(s:AgentSettings) {
  if (s.mode!=='pi') return;
  endpoint(s.provider,s.baseUrl,s.api);
  if (!validModel(s.model))throw new Error('请先在首页右上角的设置中选择模型，或用“本页操作”直接选择。');
}

export async function service(s:AgentSettings,op:'status'|'models'|'save'|'clear',key='',signal?:AbortSignal) {
  const {provider,api,model,access,baseUrl}=s;
  endpoint(provider,baseUrl,api);
  const r=await fetch('/__bp/pi/settings',{method:'POST',signal,redirect:'error',
    headers:{'Content-Type':'application/json','X-BP-Action':'pi'},
    body:JSON.stringify({op,settings:{provider,api,model,access,baseUrl,key}})});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'服务设置未生效。');
  return result as {hasKey?:boolean;models?:string[]};
}
export function snapshot(state:ToolState, api?:ToolApi, content=false) {
  const doc=content?toolDoc():null;
  const { subject, facts, summary, canUndo, busy, question } = state;
  return {...(doc?{content:readContent(doc,{}).text}:{}),...(api?.inspect?{details:api.inspect()}:{}),subject,view:observe(state), facts:facts.map(({text,note,warn})=>({text,note,warn})), summary, canUndo, busy,
    question:question && {title:question.title,why:question.why,options:question.options.map(o=>o.name)}};
}
export function describe(page:ReturnType<typeof snapshot>) {
  return [page.subject,...page.facts.map(f=>[f.text,f.note].filter(Boolean).join(' ')),...page.summary,
    page.question?.title,...(page.view?.dialogs.map(d=>'当前窗口 · '+d)??[]),
    page.view?.selected.length?'已选 · '+page.view.selected.join('、'):'', page.busy?'正在处理，结果可能还会变化。':''].filter(Boolean).join('\n');
}
// A comparison for an unselected option may finish in the background.
// Bind to the actual data, selection and available options, not that preview.
export const stamp = (s:ToolState,view=observe(s)) => JSON.stringify([
  s.revision,s.subject,s.facts,s.summary,s.busy,s.canUndo,s.question?.id,s.question?.options.map(o=>[o.id,o.current]),
  view?.dialogs,view?.selected,view?.fields
]);

export function menu(id:string, api:ToolApi, state:ToolState): ToolAction[] {
  const items:ToolAction[] = [
    ...api.actions().map(({id,label,note})=>({id:'tool:'+id,label,note})),
    ...(state.question?.options.map(o=>({id:'option:'+o.id,label:o.name,note:state.question!.title}))??[]),
    ...(state.canUndo?[{id:'host:undo',label:'撤销'}]:[]),
    ...api.panels.map(p=>({id:'panel:'+p.id,label:p.label,note:'原工具面板'})),
    {id:'host:home',label:'返回首页'}, {id:'host:theme',label:'切换主题'},
    {id:'host:light',label:'浅色模式'}, {id:'host:dark',label:'深色模式'},
    ...SHOWN.filter(t=>t.id!==id).map(t=>({id:'open:'+t.id,label:'打开'+t.name,note:t.app})),
  ];
  const counts=new Map<string,number>();
  for (const item of items) counts.set(item.id,(counts.get(item.id)??0)+1);
  return items.filter(a=>counts.get(a.id)===1 && a.id.length<=512 && a.label?.trim());
}

export async function execute(item:ToolAction, api:ToolApi, state:ToolState, say:(text:string)=>Promise<Reply>|Reply):Promise<Reply> {
  if (item.id.startsWith('tool:')) {
    const doc=toolDoc();
    const reply=await api.run(item.id.slice(5));
    if(doc)record(doc,'已调用 '+item.label);
    // Native stores and the bridge publish on animation frames. Do not release
    // the next turn while the previous synchronous mutation is still pending.
    await new Promise<void>(done=>{
      const timer=setTimeout(done,180);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timer);done();}));
    });
    return reply;
  }
  if (item.id.startsWith('panel:')) {
    api.openNative(item.id.slice(6));
    return {text:'已调用“'+item.label+'”。'};
  }
  if (item.id.startsWith('option:') && state.question) {
    return {text:api.choose(state.question.id,item.id.slice(7)) || '该问题已失效。'};
  }
  if (item.id==='host:undo') {
    api.undo();
    return {text:'已调用撤销。'};
  }
  // Only labels constructed here, never the model's text, enter the host router.
  return say(item.label);
}

type Page = ReturnType<typeof snapshot>;
export interface LocalContext {
  prior?:string[]; continuing?:boolean; planner?:string;
  operations?:ToolOperation[];
  history?:{ask:string;text:string}[];
}
type PiResult = {version:string;ref?:string;continueTask?:boolean|string} & ({kind:'answer';text:string}|{kind:'operation';name:string;args:Record<string,unknown>}|{kind:'read';page:Page}|{kind:'propose';id:string}|{kind:'clarify'|'list'|'examples'});
export async function askPi(s:AgentSettings, tool:string, text:string, page:Page, actions:ToolAction[], signal:AbortSignal, key?:string, context:LocalContext={}):Promise<PiResult> {
  validate(s);
  const {provider,model,baseUrl,access,api}=s;
  const {prior,...shared}=context;
  const contextForModel=provider==='local'||s.sharePage?shared:{
    prior,planner:context.planner,continuing:context.continuing,
    registered:context.operations?.map(op=>op.name)
  };
  const res=await fetch('/__bp/pi',{method:'POST',signal,redirect:'error',
    headers:{'Content-Type':'application/json','X-BP-Action':'pi'},
    body:JSON.stringify({tool,text,page,actions,...contextForModel,...(s.sharePage?{sharePage:true}:{}),settings:{provider,model,baseUrl,access,api,key}})});
  const data=await res.json().catch(()=>null);
  if (!res.ok || !data?.kind) throw new Error(data?.error || 'Pi 服务未连接，请用新版 BioPlatform 本机服务打开。');
  return data;
}

// For a new diagram the provider needs the user's prompt and one fixed
// declaration only, even when page sharing has been explicitly enabled.
export async function planDiagram(s:AgentSettings,text:string,signal:AbortSignal,tool:'biosketcher'|'figsmith',base?:Pathway){
  const method=tool==='figsmith'?pathwayMethod:diagramMethod;
  validate(s);
  const {provider,model,baseUrl,access,api}=s;
  const page={subject:'',facts:[],summary:[],question:null,busy:false,canUndo:false};
  const res=await fetch('/__bp/pi',{method:'POST',signal,redirect:'error',
    headers:{'Content-Type':'application/json','X-BP-Action':'pi'},
    body:JSON.stringify({tool,text,page,...(base?{base,sharePage:s.sharePage}:{}),actions:[],operations:[method],settings:{provider,model,baseUrl,access,api}})});
  const data=await res.json().catch(()=>null);
  if(!res.ok||data?.kind!=='operation'||data.name!==method.name)
    throw Error(data?.error||'模型没有生成完整的图示结构。画板未变。');
  return {name:method.name,args:data.args};
}

export async function checkPi(s:AgentSettings,signal:AbortSignal,key?:string) {
  const page={subject:'连接测试',view:undefined,summary:[],facts:[],busy:false,canUndo:false,question:null};
  const result=await askPi({...s,access:'read'},'sigcurve','读取当前页面的状态',page,[],signal,key);
  if(result.kind!=='read' || result.page.subject!==page.subject) throw new Error('模型未正确调用页面读取工具。');
  return 'Pi '+result.version+' 已连接，读取测试通过。';
}
