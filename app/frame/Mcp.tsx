import {SHOWN} from '../shared/tools';
import {guides} from '../shared/workflows';
import {useEffect,useRef,useState} from 'react';
import type {Host,ToolAction,ToolApi,ToolState,Reply} from '../shared/bridge';
import type {McpAccess} from '../shared/pi';
import {execute,menu,snapshot,stamp} from './agent';
import {phase,record,toolDoc} from './observe';
import {act,settle,type Step} from './hands';
import {byRef,label,picture,readContent,secret} from './sight';
import {begin,chooserAsked,end,fill,flush,nap,takeChooser,waitingChooser,type Errand} from './reach';

type Request={id:string;tab:string;args?:Record<string,unknown>;op:'operations'|'invoke'|'read'|'actions'|'look'|'text'|'inspect'|'run'|'act'|'give'|'open';
  revision?:string;action?:string;query?:string;tool?:string;name?:string;steps?:Step[];files?:string[];
  to?:string;within?:string;search?:string;from?:number;picture?:boolean;accept?:boolean};
type Proposal={id:string;label:string;note?:string;decide:(accept:boolean)=>Promise<void>};
interface Props{
  tool:string;api?:ToolApi;access:McpAccess;busy:boolean;
  latest:()=>ToolState|undefined;say:(text:string)=>Promise<Reply>|Reply;
}
const post=(path:string,data:object,signal:AbortSignal)=>fetch('/__bp/mcp/'+path,{
  method:'POST',body:JSON.stringify(data),redirect:'error',signal,
  headers:{'Content-Type':'application/json','X-BP-Action':'page'}
});
const WINDOW=crypto.randomUUID();
const STATUS={read:'已连接 · 只读',confirm:'已连接 · 逐次确认',direct:'已连接 · 直接操作'};
const VERBS={click:'点击',type:'输入',press:'按键',choose:'选择',drag:'拖动',hover:'移动鼠标',scroll:'滚动',wait:'等候'};
/** In a person's words, for the confirmation. */
function plan(req:Request):{label:string;note?:string} {
  if(req.op==='give')return {label:'打开文件',note:req.files?.join('、').slice(0,300)};
  const steps=req.steps??[];
  return {label:steps.length+' 步页面操作',note:steps.slice(0,8).map(s=>{
    const el=s.ref&&byRef(s.ref);
    return VERBS[s.do]+(el?'“'+label(el).slice(0,30)+'”':'')+(s.do==='type'?' '+(s.text??'').slice(0,40):s.key??s.value??'');
  }).join('，')+(steps.length>8?'……':'')};
}

async function give(doc:Document,api:ToolApi,files:File[],to?:string):Promise<string> {
  const win=doc.defaultView as Window&typeof globalThis, names=files.map(f=>f.name).join('、');
  const asked=takeChooser(win);
  if(asked&&!to){asked.give(files);return '已把 '+names+' 交给页面的文件选择框。';}
  const at=to?byRef(to):null;
  if(at&&secret(at))throw Error('密码和密钥只能由用户自己填写。');
  if(to&&(!at||at.ownerDocument!==doc))throw Error('没有编号 '+to+'，页面已变化，请重新读取。');
  const fits=(input:HTMLInputElement)=>!input.disabled&&(!input.accept||files.every(f=>input.accept.split(',').some(a=>{
    const rule=a.trim().toLowerCase();
    return rule.startsWith('.')?f.name.toLowerCase().endsWith(rule):rule==='*/*'||!!f.type&&(rule===f.type||rule.endsWith('/*')&&f.type.startsWith(rule.slice(0,-1)));
  })));
  const chosen=at?.matches('input[type=file]')?at:at?.querySelector('input[type=file]')??(at as HTMLLabelElement|null)?.control;
  if(chosen?.matches('input[type=file]')){fill(chosen as HTMLInputElement,files);return '已把 '+names+' 放进“'+(label(chosen)||'文件输入框')+'”。';}
  if(!at){
    let refused='';
    if(api.take){
      try{return await api.take(await Promise.all(files.map(async f=>({name:f.name,bytes:new Uint8Array(await f.arrayBuffer())}))));}
      catch(e){refused=(e as Error).message;}
    }
    const inputs=[...doc.querySelectorAll<HTMLInputElement>('input[type=file]')].filter(fits);
    // Prefer an input that names this kind of file over one that takes anything.
    const input=inputs.find(i=>i.accept)??inputs[0];
    if(input){fill(input,files);return '已把 '+names+' 放进“'+(label(input)||input.title||input.accept||'文件输入框')+'”。';}
    if(refused&&/放入|只|支持|一次/.test(refused)&&!doc.querySelector('canvas,[class*=drop],[id*=drop]'))throw Error(refused);
  }
  const box=new win.DataTransfer(), spot=at??doc.querySelector('[class*=drop i],[id*=drop i]')??doc.elementFromPoint(win.innerWidth/2,win.innerHeight/2)??doc.body;
  for(const f of files)box.items.add(f);
  const r=spot.getBoundingClientRect();
  for(const type of ['dragenter','dragover','drop'])spot.dispatchEvent(new win.DragEvent(type,{bubbles:true,cancelable:true,composed:true,dataTransfer:box,clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
  return '已把 '+names+' 拖进页面。请看画面确认是否打开。';
}

export function Mcp(props:Props){
  const {tool,api,access}=props;
  const current=useRef(props);current.current=props;
  const [proposal,ask]=useState<Proposal|null>(null),[status,tell]=useState('正在连接'),[working,work]=useState('');
  const halt=useRef(()=>{});
  useEffect(()=>{
    const ctrl=new AbortController(),signal=ctrl.signal;
    let executing=false,left=false,stopped=false;
    let pending='',previous='',revision=crypto.randomUUID();
    halt.current=()=>{stopped=true;};
    const read=()=>{
      const s=current.current.latest();
      if(!s||!api)throw Error('请重新读取当前工具。');
      const actions=menu(tool,api,s).map(a=>({...a,phase:phase(a.label)}));
      const page=snapshot(s,api),operations=api.operations?.()??[];
      const next=JSON.stringify([stamp(s,page.view),page.details,actions,operations]);
      if(next!==previous){previous=next;revision=crypto.randomUUID();}
      return {revision,page,actions,operations,guide:guides[tool],access,tool};
    };
    const page=()=>{const doc=toolDoc();if(!doc)throw Error('页面尚未就绪。');return doc;};
    const busy=()=>!left&&!!current.current.latest()?.busy;

    async function perform(req:Request,item:ToolAction|undefined,name:string):Promise<object> {
      const doc=page(),win=doc.defaultView!,job:Errand={signal,direct:access==='direct',accept:req.accept===true,notes:[],files:[]};
      let choosing=false,result:{message?:string;done?:string[];error?:string;picture?:string}={};
      begin(job);
      try{
        const chooser=chooserAsked().then(()=>{choosing=true;return {};});
        const s=current.current.latest();
        if(!s||!api)throw Error('请重新读取当前工具。');
        if(req.op==='invoke'){
          if(!api.invoke||!req.name||!req.args||(req.revision&&read().revision!==req.revision))throw Error('页面已变化，请重新读取。');
          const reply=await api.invoke(req.name,req.args,()=>stopped||left||signal.aborted||
            current.current.access!==access||current.current.api!==api||!current.current.latest());
          result={...reply.details,message:reply.text,picture:reply.picture};
          record(doc,'已调用 '+req.name);
        }else if(req.op==='run')result=await Promise.race([execute(item!,api,s,current.current.say).then(r=>({message:r.text})),chooser]);
        else if(req.op==='act'){
          await settle(doc,busy,4,()=>stopped||left);
          result=await act(doc,req.steps??[],busy,()=>stopped||left||choosing);
        }else if(req.op==='give'){
          const files=await Promise.all((req.files??[]).map(async(name,index)=>{
            const got=await post('take',{id:req.id,tab:req.tab,index},signal);
            if(!got.ok)throw Error('没能读到文件 '+name+'。');
            const type=({csv:'text/csv',tsv:'text/tab-separated-values',txt:'text/plain',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',tif:'image/tiff',tiff:'image/tiff',pdf:'application/pdf'} as Record<string,string>)[name.split('.').pop()!.toLowerCase()];
            return new (win as Window&typeof globalThis).File([await got.arrayBuffer()],name,{type:type??''});
          }));
          if(stopped||left)throw Error('已停止。');
          result={message:await give(doc,api,files,req.to)};
          record(doc,'打开 '+files.map(f=>f.name).join('、').slice(0,80));
        }else throw Error('操作不可用。');
        if(!left&&!stopped)await settle(doc,busy,req.op==='give'?12:6,()=>stopped||left);
        // An export can take a moment to compute.
        const saves=/下载|导出|保存|另存|export|download|save/i;
        if(job.direct&&!result.error&&!choosing&&(item&&saves.test(item.label)||result.done?.some(d=>saves.test(d))))
          for(let i=0;i<40&&!job.files.length&&!stopped&&!left&&!doc.querySelector('dialog[open],[role=dialog],[aria-modal=true]');i++)await nap(150);
        for(let i=0;i<job.files.length;i++){
          const {name,blob}=job.files[i];
          try{
            const sent=await fetch('/__bp/mcp/made',{method:'POST',signal,body:await blob,redirect:'error',headers:{'Content-Type':'application/octet-stream','X-BP-Action':'page',
              'X-BP-Job':req.id,'X-BP-Tab':req.tab,'X-BP-Name':encodeURIComponent(name)}});
            if(!sent.ok)throw Error((await sent.json().catch(()=>({}))).error);
          }catch(e){job.notes.push('没能保存 '+name+'。'+((e as Error).message||''));}
        }
      }catch(e){result={...result,error:(e as Error).message||'操作未完成，请重新读取页面。'};}
      finally{await flush();end(job);}
      const extra={...(job.notes.length?{notes:job.notes}:{}),...(stopped?{error:'用户停止了操作。'}:{})};
      if(left)return {operation:name,...result,...extra,changedPage:true};
      if(choosing){
        const c=waitingChooser(win);
        Object.assign(extra,{needsFile:'页面在等用户选文件'+(c?.accept?'（'+c.accept+'）':'')+'。请用 give_files 提供，或按 Escape 放弃。'});
      }
      const after=read();
      const look=result.picture??(stopped||req.picture===false||result.error&&req.op==='invoke'?undefined:await picture(doc).then(p=>p.url,()=>undefined));
      return {operation:name,...result,...extra,revision:after.revision,page:after.page,picture:look};
    }

    async function receive(req:Request){
      const reply=(result:unknown)=>post('answer',{id:req.id,tab:req.tab,result},signal).catch(()=>{});
      try{
        if(left)return void reply({error:'请重新列出已共享页面。'});
        if(req.op==='open'){
          if(access==='read')return void reply({error:'本页仅允许读取。'});
          if(pending||current.current.busy)return void reply({error:'还有操作未完成。'});
          pending=req.id;
          const decide=async(accept:boolean)=>{
            if(signal.aborted||pending!==req.id)return;
            ask(null);
            if(!accept){pending='';return void reply({error:'用户取消了操作。'});}
            const job:Errand={signal,direct:false,accept:false,notes:[],files:[]};
            executing=true;
            try{
              begin(job);
              await (window as unknown as {bioplatform:Host}).bioplatform.open(req.tool!);
              await flush();
              await reply({message:'已打开。',changedPage:left});
            }catch(e){await reply({error:(e as Error).message});}
            finally{end(job);pending='';executing=false;if(left)ctrl.abort();}
          };
          if(access==='direct')return void decide(true);
          api?.setOpen(true);
          ask({id:req.id,label:'打开'+SHOWN.find(t=>t.id===req.tool)?.name,decide});
          return;
        }
        if(!api)return void reply(req.op==='read'?{tool,access,revision,page:{subject:'首页',facts:[],summary:['还没有打开工具。请用 open_tool 打开一个。'],busy:false}}:
          {error:'现在在首页，请先用 open_tool 打开一个工具。'});
        // Whatever the page last did may not be on record yet if its window is covered.
        await flush();
        const observed=read();
        if(req.op==='operations')return void reply({...observed,page:undefined,actions:undefined});
        if(req.op==='read')return void reply({...observed,actions:undefined,operations:undefined,actionCount:observed.actions.length});
        if(req.op==='actions'){
          const q=(req.query||'').toLowerCase();
          return void reply({...observed,page:undefined,operations:undefined,actions:observed.actions.filter(a=>
            [a.label,a.note,a.phase,a.id].join(' ').toLowerCase().includes(q))});
        }
        if(req.op==='text')return void reply({tool,...readContent(page(),req)});
        if(req.op==='look'){const {url,...size}=await picture(page(),req.within);return void reply({tool,subject:observed.page.subject,...size,picture:url});}
        if(req.op==='inspect'){
          const method=observed.operations.find(o=>o.name===req.name&&o.readOnly);
          if(!method||!api.invoke)return void reply({error:'当前页没有这个只读方法。'});
          const r=await api.invoke(method.name,req.args??{});
          return void reply({...r.details,message:r.text,picture:r.picture});
        }
        if(req.op==='invoke'&&req.name==='plot_table')req.name=tool==='sigcurve'?'stats_plot_table':'figure_plot_table';
        if(access==='read')return void reply({error:'本页仅允许读取。'});
        if(pending||current.current.busy||req.op==='run'&&observed.page.busy)return void reply({error:'还有操作未完成。'});
        const op=req.op==='invoke' && api.invoke && req.args && observed.operations.find(o=>o.name===req.name);
        const item=req.op==='run'?observed.actions.find(a=>a.id===req.action):op?{
          id:op.name,label:op.name,note:op.description+'\n'+JSON.stringify(req.args,null,2)
        }:undefined;
        if(req.op==='invoke'&&(!item||observed.page.busy||req.revision&&req.revision!==observed.revision))
          return void reply({error:'操作不可用或页面已变化。请重新读取。'});
        if(req.op==='run'&&(!item||req.revision&&req.revision!==observed.revision))return void reply({error:'操作不可用或页面已变化。请重新读取。'});
        const {label:name,note}=item??plan(req), agreed=observed.revision;
        pending=req.id;stopped=false;
        const go=async()=>{
          executing=true;work(name);
          try{
            const result=await perform(req,item,name);
            await reply(result);
            const text=(result as {error?:string;message?:string}).error??(result as {message?:string}).message;
            if(!left)tell(text?text.slice(0,80):'已完成 '+name);
          }catch{await reply({error:'操作未完成，请重新读取页面。'});}
          finally{pending='';executing=false;work('');if(left)ctrl.abort();}
        };
        if(access==='direct')return void go();
        api.setOpen(true);
        ask({id:req.id,label:name,note,async decide(accept){
          if(signal.aborted||pending!==req.id)return;
          ask(null);
          if(!accept){pending='';return void reply({error:'用户取消了操作。'});}
          let s:ToolState|undefined,now='';
          try{now=read().revision;s=current.current.latest();}catch{ /* Handled as a change. */ }
          if(!s||s.busy||current.current.busy||now!==agreed){pending='';return void reply({error:'页面状态或权限已变化，未执行。'});}
          await go();
        }});
      }catch(e){void reply({error:(e as Error).message||'页面尚未就绪。'});}
    }
    async function connect(){
      while(!signal.aborted){
        try{
          const response=await post('connect',{tool,access,window:WINDOW},signal);
          if(!response.ok||!response.body)throw Error();
          let buffer='';
          const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
          for(;;){
            const {value,done}=await reader.read();
            if(signal.aborted||done)break;
            const lines=(buffer+value).split('\n');
            buffer=lines.pop()!;
            for(const line of lines){
              const data=JSON.parse(line);
              if(data.connected)tell(STATUS[access]);
              else if(data.cancel){if(data.cancel===pending){stopped=true;if(!executing){ask(null);pending='';}}}
              else void receive(data);
            }
          }
        }catch{ /* A preview restart closes the channel. Rejoin with a new tab id. */ }
        if(signal.aborted)return;
        tell('正在重连');ask(null);if(!executing)pending='';
        await nap(2500);
      }
    }
    void connect();
    // Chrome may freeze a tab that has been out of sight for long. Holding a lock keeps it running.
    void navigator.locks?.request('bp-mcp-'+WINDOW,{mode:'shared',signal},()=>new Promise<void>(done=>signal.addEventListener('abort',()=>done()))).catch(()=>{});
    return ()=>{left=true;if(!executing)ctrl.abort();ask(null);};
  },[api,tool,access]);
  if(!api&&!proposal)return null;
  return <div className={api?'bp-mcp-bar':'bp-mcp-bar bp-home-confirm'} aria-live="polite">
    {proposal?<><p>MCP 请求执行“{proposal.label}” {proposal.note}</p><div className="bp-confirm">
      <button type="button" onClick={()=>proposal.decide(false)}>取消</button>
      <button className="main" type="button" disabled={props.busy} onClick={()=>proposal.decide(true)}>确认执行</button>
    </div></>:working?<div className="bp-working"><span>MCP 正在操作 · {working}</span><button type="button" onClick={()=>halt.current()}>停止</button></div>:
      <span title={status}>MCP · {status}</span>}
  </div>;
}
