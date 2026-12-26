import {localAction,localMethod,wantsAdvice} from '../shared/scope';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {CopilotRun,Reply,ToolAction,ToolApi,ToolOperation,ToolState} from '../shared/bridge';
import type {AgentSettings,McpAccess} from '../shared/pi';
import {guides} from '../shared/workflows';
import {openingAction,requestedTool,retiredMessage} from '../shared/tools';
import {contextFor} from './context';
import {nativeIntent} from './nativeIntent';
import {currentPathway,expandRequest,isPathwayRequest,pathwayMethod} from '../shared/pathway';
import {isDiagramRequest} from '../shared/diagram';
import {askPi,describe,planDiagram} from './agent';
import {type Message,type ToolReceipt,useConversations} from './conversations';
import {callTool,discover,type McpEndpoint,type McpTool} from './mcpClient';
import {offlineOperation,sketchIntent,type Invocation} from './operationIntent';

export interface ChatProps {
  store:ReturnType<typeof useConversations>; previews:{current:Map<string,string>};
  id:string; app:string; api:ToolApi; state:ToolState; active:boolean;
  settings:AgentSettings; configure:()=>void; changeAccess:(access:McpAccess)=>void; arrival:string; latest:()=>ToolState|undefined;
  say:(text:string)=>Promise<Reply>|Reply;
}

type Remote={server:McpEndpoint;tool:McpTool};
type Pending = {
  automatic:boolean; step:number; message:string; revision:string; label:string; note?:string;
  copilot?:CopilotRun; action?:ToolAction; operation?:Invocation; service?:Remote; remaining:string[];
};
type Selection = {message:string; revision:string; items:ToolAction[]; native?:boolean};
type PageMcp=Awaited<ReturnType<typeof import('./pageMcp').openPageMcp>>;
// Errors from the tool iframe belong to a different JavaScript realm.
const errorText=(e:unknown)=>e&&typeof e==='object'&&'message' in e&&typeof e.message==='string'&&e.message
  ?e.message:'没有收到工具的执行结果。';

async function discoverTools(id:string,settings:AgentSettings, signal:AbortSignal) {
  const links=new Map<string,Remote>(), methods:ToolOperation[]=[], errors:string[]=[];
  const servers=settings.servers?.filter(s=>s.enabled&&s.tool===id)??[];
  const results=await Promise.allSettled(servers.map(s=>discover(s,signal)));
  signal.throwIfAborted();
  for(const [i,result] of results.entries()){
    const server=servers[i];
    if(result.status==='rejected'){errors.push(server.name+' · '+errorText(result.reason));continue;}
    for(const tool of result.value){
      const name=('mcp__'+links.size+'__'+tool.name.replace(/[^a-zA-Z0-9_-]/g,'_')).slice(0,64);
      links.set(name,{server,tool});
      methods.push({name,description:(server.name+' · '+tool.name+' '+tool.description).slice(0,1000),inputSchema:tool.inputSchema});
    }
  }
  return {links,methods,errors};
}

export function useChat({id,app,api,active,settings,latest,say,store,previews}:ChatProps) {
  const {current:chat}=store;
  const [pending,propose]=useState<Pending>();
  const [selection,offer]=useState<Selection>();
  const [sending,sendStatus]=useState('');
  const [thinking,think]=useState('');
  const [notice,notify]=useState('');
  const request=useRef<AbortController|null>(null);
  const pi=settings.mode==='pi', readOnly=settings.access==='read', directMode=settings.access==='direct';
  const historyRef=useRef(chat);
  historyRef.current=chat;
  const text=chat.drafts[id]??'';
  function setText(value:string){store.change(chat.id,c=>({drafts:{...c.drafts,[id]:value}}));}
  function patch(message:string,values:Partial<Message>){
    store.change(chat.id,c=>({messages:c.messages.map(m=>m.id===message?{...m,...values}:m)}));
  }
  function reset(){
    propose(undefined);offer(undefined);notify('');
  }
  useLayoutEffect(()=>{
    reset();
    return ()=>request.current?.abort();
  },[chat.id,api,active,settings]);
  const start=async()=>{
    const {openPageMcp}=await import('./pageMcp');
    return openPageMcp({tool:id,api,readonly:readOnly,direct:directMode,latest,say,signal:request.current?.signal});
  };

  useEffect(()=>{
    if(!active||!api.copilot)return;
    return api.copilot.listen((prompt,run)=>{
      if(request.current||pending||!latest())return false;
      api.setOpen(true);
      void send(prompt,[],false,false,0,undefined,run);
      return true;
    });
  });
  async function send(input=text, next:string[]=[], fromDraft=true, forceList=false,step=0,previous?:Message,nativeRun?:CopilotRun){
    const ask=input.trim();
    if(!ask||request.current||!active||!latest())return;
    if(fromDraft)setText('');
    const message=crypto.randomUUID(), controller=new AbortController(), {signal}=controller;
    request.current=controller;
    reset();
    sendStatus('正在读取当前页面…');think(step&&ask===previous?.ask?'':ask);
    let modelRef:string|undefined;
    const add=(text:string,receipts?:ToolReceipt[],nativeReceipt=false)=>{
      if(signal.aborted&&!nativeReceipt)return;
      const m={id:message,tool:id,app,ask,text,time:Date.now(),receipts,modelRef,continuation:step>0&&ask===previous?.ask};
      store.change(chat.id,c=>({messages:[...c.messages,m]}));
    };
    let client:PageMcp|undefined;
    try{
      const retired=retiredMessage(requestedTool(ask));
      if(retired)return add(retired);
      const direct=/^\/?[a-z][\w]+\s*\{/.test(ask);
      const model=pi&&settings.model;
      const share=settings.provider==='local'||settings.sharePage===true;
      const parts=nativeRun||direct||model?[ask]:ask.split(/(?:[，,。]?然后|[，,。]再|接着)\s*/).filter(s=>s.trim());
      const command=parts.shift()?.trim()||ask;
      const remaining=[...parts,...next];
      client=await start();
      signal.throwIfAborted();
      const {page,revision}=await client.read();
      const {actions:allActions,operations:allMethods,revision:listed}=await client.actions();
      const actions=allActions.filter(localAction);
      const operations=allMethods.filter(m=>localMethod(id,m.name));
      if(!latest())return;
      signal.throwIfAborted();
      if(revision!==listed)throw Error('页面正在变化，请稍后重试。');
      const list=(items:ToolAction[],intro=guides[id])=>{
        const methods=items===actions?operations.filter(m=>!m.name.startsWith('page_')).map(o=>o.name+' · '+o.description):[];
        const output=[items.map(a=>a.label).join('、'),...methods].join('\n');
        add(readOnly?'只读模式下可查看这些操作。\n'+items.map(a=>a.label).join('、'):intro,
          [{server:app,name:'list_actions',output}]);
        if(!readOnly&&items.length)offer({message,revision,items});
      };
      const proposeAction=(item:ToolAction,more:boolean|string=false)=>{
        if(step&&previous?.receipts?.[0]?.name==='run_action'&&previous.receipts[0].input===item.label)
          throw Error('已停止重复调用。');
        propose({message,revision,automatic:directMode,step,action:item,label:item.label,note:item.note,remaining:more?[typeof more==='string'?more:ask,...remaining]:remaining});
        add('“'+item.label+'”未执行。');
      };
      const proposeOperation=(op:Invocation,service?:Remote,more:boolean|string=false)=>{
        const tool=service?.tool??operations.find(t=>t.name===op.name);
        if(!tool)throw Error('当前页面没有这个方法。');
        const label=(service?.server.name??app)+' · '+tool.name;
        const safeRead=!service&&'readOnly' in tool&&tool.readOnly===true;
        if(readOnly&&!safeRead)throw Error('当前为只读模式。');
        const last=previous?.receipts?.[0];
        if(step&&last?.name===tool.name&&previous?.ask===ask){
          // A single native drawing accepts a batch. Never replay it on
          // auto-continuation, even if the model varied a colour or label.
          if(!service&&['figure_draw','sketch_draw'].includes(tool.name)&&!last.failed)return;
          if(last.input===JSON.stringify(op.args,null,2))throw Error('已停止重复调用。');
        }
        propose({message,revision,automatic:directMode||safeRead,step,operation:op,service,label,note:tool.description,remaining:more?[typeof more==='string'?more:ask,...remaining]:remaining});
        add('“'+label+'”未执行。');
      };
      const stateReply=async()=>{
        const latestPage=(await client!.read()).page;
        const result=describe(latestPage);
        add(result,[{server:app,name:'read_page',output:JSON.stringify(latestPage.details??latestPage.view??{},null,2)}]);
      };
      if(forceList)return list(actions);
      // Only the upstream drawer can submit a run with its own provider.
      // The shared chat always stays on the user's selected model.
      if(nativeRun){
        if(readOnly)return add('当前为只读模式。');
        propose({message,revision,automatic:directMode,step,copilot:nativeRun,label:nativeRun.label,
          note:settings.sharePage?'允许使用当前页面内容。':'只提交本轮输入。',remaining:[]});
        return add('等待调用 '+nativeRun.label+'。');
      }
      // Advice and explicit no-edit requests never enter local write shortcuts.
      const discuss=model&&!direct&&wantsAdvice(command);
      const independent=!discuss&&nativeIntent(id,command,operations);
      if(independent)return proposeOperation(independent);
      const base=id==='figsmith'&&expandRequest(command)?currentPathway(page.details):undefined;
      const pathway=id==='figsmith'&&(!!base||isPathwayRequest(command));
      if(!discuss&&!direct&&model&&!step&&(pathway||id==='biosketcher'&&isDiagramRequest(command))){
        if(readOnly)return add('当前为只读模式。');
        if(page.busy)throw Error('请等待画板就绪。');
        sendStatus('正在组织图中要素和连接关系…');
        if(pathway&&!operations.some(op=>op.name===pathwayMethod.name))
          throw Error('组图页面没有加载通路绘图方法，请刷新后重试。');
        if(base&&settings.provider!=='local'&&!settings.sharePage)
          throw Error('续画需要读取当前图。可选择本机模型，或在设置里允许把页面内容发给当前模型。');
        const plan=await planDiagram(settings,command,signal,pathway?'figsmith':'biosketcher',base);
        signal.throwIfAborted();
        if(!latest())return;
        return proposeOperation(plan);
      }
      if(!discuss&&id==='biosketcher'&&!direct){
        const op=sketchIntent(command,page.details??{});
        if(op){
          if(readOnly&&!operations.some(o=>o.name===op.name&&o.readOnly))return add('当前为只读模式。');
          return proposeOperation(op);
        }
      }
      const openId=!discuss&&(openingAction(id,command,allActions)??allActions.find(a=>
        a.id.startsWith('host:')&&a.label===command.replace(/^(?:请|帮我)+/,'').replace(/[！!。]$/,''))?.id);
      if(openId){
        if(readOnly)return add('当前为只读模式。');
        if(page.busy)throw Error('页面正在处理，请等计算完成后再试。');
        return proposeAction(allActions.find(a=>a.id===openId)!);
      }
      if(!discuss&&model&&!share&&!direct&&!/^\/mcp\s/i.test(command)){
        // A private external request can still use parameters resolved by
        // the local editor. Keep multi-step model requests on their usual path.
        const op=offlineOperation(id,command,page.details??{},operations, {explicit:true});
        if(op)return proposeOperation(op);
      }
      if(!model || direct || /^\/mcp\s/i.test(command)){
        if(/^(?:可用操作|本页操作|命令列表)[。？?]?$/.test(command))return list(actions);
        if(/^(?:请|帮我|显示|查看|看看|看一下|总结一下|读取)*(?:页面信息|当前页面|当前文件(?:是什么)?|结果|状态|当前状态|摘要|总结|目前有多少项|有什么结果需要注意)[？。?！!]*$/.test(command))
          return await stateReply();
        if(/^(?:请)?(?:先别|别|不要|取消操作)/.test(command))return add('没有执行操作。');
        if(/能做什么|怎么用|想看一下帮助|你会什么/.test(command)&&!direct)return add(guides[id]+'\n'+operations.map(o=>o.description).join('\n'));
        if(page.busy)throw Error('页面正在处理，请等计算完成后再试。');
        const op=offlineOperation(id,command,page.details??{},operations);
        if(op)return proposeOperation(op);
        if(direct)throw Error(readOnly?'当前为只读模式。':'没有这个方法。请展开页面信息查看本页支持的方法。');
        if(readOnly)return add('当前为只读模式。');
        if(/^\/mcp\s/i.test(command)) {
          const match=/^\/mcp\s+(.+?)\s+(\S+)\s+(\{[\s\S]*\})$/i.exec(command);
          if(!match)throw Error('请按 /mcp 服务名 工具名 {参数} 输入。');
          const catalog=await discoverTools(id,settings,signal);
          const service=[...catalog.links.values()].find(s=>s.server.name===match[1]&&s.tool.name===match[2]);
          if(!service)throw Error(catalog.errors.join('\n')||'没有找到该 MCP 工具。');
          return proposeOperation({name:service.tool.name,args:JSON.parse(match[3])},service);
        }
        if(!pi){
          const reply=await say(ask);
          if(reply.choices?.length&&!signal.aborted)offer({message,revision,items:reply.choices,native:true});
          // A transfer can switch tools mid-call. Keep the native receipt in
          // the originating chat even though the old page is no longer active.
          return add(reply.text,undefined,true);
        }
        const q=command.replace(/^(?:请|帮我|执行|麻烦|我想要?)+/,'').replace(/[。！!]$/,'');
        const hits=actions.filter(a=>a.label===q || a.id==='tool:'+q || a.label==='打开'+q);
        if(hits.length===1)return proposeAction(hits[0]);
        const matches=actions.filter(a=>q.length>1&&a.label.includes(q.replace(/^(打开|加载|试用)/,'')));
        if(matches.length===1)return proposeAction(matches[0]);
        if(matches.length)return list(matches,'有多项匹配，请选择。');
        return add('没有识别出具体操作。'+guides[id]+'\n可在“页面信息”里查看方法和参数，或在助手设置中选择已有的本机模型。');
      }
      const local=settings.provider==='local';
      sendStatus('正在查找可用工具…');
      const catalog=await discoverTools(id,local&&!readOnly&&!discuss&&!page.busy?settings:{...settings,servers:[]},signal);
      if(catalog.errors.length)notify(catalog.errors.join('\n'));
      signal.throwIfAborted();
      if(!latest()||historyRef.current.id!==chat.id||historyRef.current.tool!==id)return;
      const {history}=contextFor(historyRef.current,previous);
      const methods=[...operations.filter(o=>o.name!=='sketch_diagram'&&o.name!==pathwayMethod.name),...catalog.methods];
      if(methods.length>96)notify('本轮只向 Pi 提供前 96 个方法。可停用暂时不用的服务。');
      const prior=historyRef.current.messages.filter(m=>m.tool===id&&typeof m.modelRef==='string')
        .slice(-6).map(m=>m.modelRef!);
      sendStatus('正在思考…');
      const result=await askPi(discuss?{...settings,access:'read'}:settings,id,command,page,actions,signal,undefined,{
        prior,continuing:step>0&&ask===previous?.ask,
        planner:operations.find(o=>o.name==='sketch_diagram'||o.name===pathwayMethod.name)?.name,
        history:history.length?history:undefined,operations:methods.slice(0,96)
      });
      if(signal.aborted||!latest())return;
      modelRef=result.ref;
      switch(result.kind){
        case 'answer':return add(result.text);
        case 'read':return await stateReply();
        case 'list':return list(actions);
        case 'examples':{
          const examples=actions.filter(a=>/示例|样例/.test(a.label));
          return examples.length?list(examples):add('本页没有能直接打开的示例。');
        }
        case 'operation':{
          if(discuss&&!operations.some(op=>op.name===result.name&&op.readOnly))throw Error('本轮只回答问题，没有执行操作。');
          const service=catalog.links.get(result.name);
          return proposeOperation({name:service?.tool.name??result.name,args:result.args},service,result.continueTask);
        }
        case 'propose':{
          const item=actions.find(a=>a.id===result.id);
          if(!item||readOnly||discuss)throw Error('当前页面没有这个操作。');
          return proposeAction(item,result.continueTask);
        }
        default:return add(readOnly?'当前为只读模式。':share?'请说明想修改的对象、数据或方法。':
          '这条指令需要更多页面信息。可指定要改的对象和改法，或用本机模型读取当前页。');
      }
    } catch(error){
      if(!signal.aborted)add(errorText(error));
      else addStopped();
    } finally {
      await client?.close();
      request.current=null;sendStatus('');think('');
    }
    function addStopped(){
      const m={id:message,tool:id,app,ask,text:'已停止，未执行操作。',time:Date.now()};
      store.change(chat.id,c=>({messages:[...c.messages,m]}));
    }
  }

  function select(item:ToolAction){
    if(!selection||readOnly)return;
    const {message,revision,native}=selection;
    const action=native?{...item,id:'tool:'+item.id}:item;
    offer(undefined);propose({message,revision,automatic:directMode,step:0,action,label:item.label,note:item.note,remaining:[]});
    patch(message,{text:'“'+item.label+'”未执行。'});
  }
  function cancel(){
    if(!pending)return;
    patch(pending.message,{text:'已取消，未执行操作。'});reset();
  }
  async function confirm(){
    if(!pending||request.current||!latest())return;
    const {message,action,operation,service,revision,remaining,copilot}=pending;
    const controller=new AbortController();
    request.current=controller;
    let client:PageMcp|undefined, proceed=false,content='';
    const receipt:ToolReceipt={server:copilot?.label??service?.server.name??app,name:copilot?'copilot_run_prompt':operation?.name??'run_action',
      input:operation?JSON.stringify(operation.args,null,2):action?.label,output:''};
    sendStatus(copilot?'正在运行 '+copilot.label+'…':'正在执行…');
    try {
      client=await start();
      controller.signal.throwIfAborted();
      if(service&&operation){
        if(readOnly||service.server.tool!==id||(await client.read()).revision!==revision||!latest())throw Error('页面已经变化，请重新发送指令。');
        receipt.output=await callTool(service.server,service.tool,operation.args,controller.signal);
      }else{
        if(copilot&&(readOnly||(await client.read()).revision!==revision))throw Error('页面或权限已变化，未运行 Copilot。');
        const reply=copilot?await copilot.execute(controller.signal,directMode?'direct':'confirm',settings.sharePage===true):
          operation?await client.invoke(operation.name,operation.args,revision):await client.run(action!.id,revision);
        if(reply.picture&&/^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(reply.picture)){
          const images=previews.current;
          if(images.size>=6)images.delete(images.keys().next().value!);
          images.set(message,reply.picture);
        }
        content=reply.text;
        receipt.output=reply.details?JSON.stringify(reply.details,null,2):reply.text;
      }
      proceed=remaining.length>0 && !!latest() && !/已取消|失败|未完成|不可用|无法/.test(content||receipt.output);
    }catch(error){
      receipt.failed=true;
      receipt.output=controller.signal.aborted?'已停止等待，请核对工具状态。':errorText(error);
    }finally{
      await client?.close();
      if(controller.signal.aborted&&latest())content='已停止后续步骤。\n'+(content||receipt.output);
      patch(message,{text:content||receipt.output,receipts:[receipt]});
      propose(undefined);request.current=null;sendStatus('');
    }
    if(proceed&&!controller.signal.aborted){
      if(pending.step>=7){notify('已完成本轮调用上限。请核对结果后继续。');return;}
      const original=chat.messages.find(m=>m.id===message);
      if(original)void send(remaining[0],remaining.slice(1),false,false,pending.step+1,
        {...original,text:content||receipt.output,receipts:[receipt]});
    }
  }
  useEffect(()=>{
    if(pending?.automatic&&!sending)void confirm();
  },[pending,sending]);
  return {store,previews:previews.current,text,setText,pending,selection,select,cancel,confirm,send,sending,thinking,notice,
    stop:()=>request.current?.abort(),reset,readOnly,pi};
}
