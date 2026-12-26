import {McpSettings} from './McpSettings';
import {useEffect, useRef, useState} from 'react';
import {Icon} from './Home';
import {providers, protocols, type AgentSettings, type McpAccess, type Provider, type Protocol,endpoint} from '../shared/pi';
import {checkPi, preferenceKey, service, validate} from './agent';
import './settings.css';

export function Settings({settings,close,save,tool}:{
  tool:string;
  settings:AgentSettings; close:()=>void; save:(s:AgentSettings)=>void;
}) {
  const [form,set]=useState(settings);
  const [key,setKey]=useState(''),[stored,hasKey]=useState(false);
  const [status,tell]=useState(''),[error,warn]=useState('');
  const [mcpHint,hint]=useState('');
  const [pending,busy]=useState('');
  const [models,offer]=useState<string[]>([]);
  const ref=useRef<HTMLDialogElement>(null);
  const running=useRef<AbortController|null>(null);
  const local=form.provider==='local', pi=form.mode==='pi';
  const preset=providers[form.provider];
  const choices=Array.from(new Set([...models,...preset[3],form.model].filter(Boolean)));
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>{running.current?.abort();dialog.close();};
  },[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    hasKey(false);
    service(form,'status','',ctrl.signal).then(res=>{if(!ctrl.signal.aborted)hasKey(!!res.hasKey);}).catch(()=>{});
    return ()=>ctrl.abort();
  },[form.provider,form.baseUrl,form.api]);
  function change(values:Partial<AgentSettings>){
    running.current?.abort();
    if('model' in values)values.sharePage=undefined;
    if('provider' in values||'baseUrl' in values||'api' in values){setKey('');offer([]);values.sharePage=undefined;}
    busy('');tell('');warn('');
    set(prev=>({...prev,...values}));
  }
  async function copyConfig(){
    try {
      const response=await fetch('/__bp/pi/mcp-config',{method:'POST',headers:{'Content-Type':'application/json','X-BP-Action':'pi'},body:'{}',redirect:'error'});
      if(!response.ok)throw Error();
      await navigator.clipboard.writeText(JSON.stringify(await response.json(),null,2));
      hint('已复制，可粘贴到 MCP 客户端。');
    }catch{hint('复制失败。可在项目目录运行 BP_PORT='+location.port+' npm run --silent config 获取配置。');}
  }
  async function perform(op:'test'|'models'|'save'|'clear'){
    running.current?.abort();
    const request=new AbortController();
    running.current=request;
    const signal=request.signal;
    busy(op);tell('');warn('');
    try{
      if(op==='test'){
        const msg=await checkPi(form,signal,key);
        if(!signal.aborted)tell(msg);
      }else if(op==='models'){
        const {models=[]}=await service(form,op,key,signal);
        if(signal.aborted)return;
        offer(models);
        if(!form.model&&models.length)set({...form,model:models[0]});
        tell('已获取 '+models.length+' 个模型。');
      }else if(op==='clear'){
        await service(form,op,'',signal);
        if(!signal.aborted){setKey('');hasKey(false);tell('已清除本机保存的密钥。');}
      }else{
        if(pi&&form.model)validate(form);
        if(pi&&!local&&!form.model)throw Error('请选择模型。');
        const baseUrl=endpoint(form.provider,form.baseUrl,form.api);
        if(pi&&key)await service(form,'save',key,signal);
        if(signal.aborted)return;
        const selected={...form,baseUrl};
        localStorage.setItem(preferenceKey,JSON.stringify(selected));
        save(selected);
      }
    }catch(e){if(!signal.aborted)warn((e as Error).message);}
    finally{if(running.current===request)busy('');}
  }
  return <dialog className="bp-settings" ref={ref} aria-labelledby="settings-title" onCancel={close}>
    <form onSubmit={e=>{e.preventDefault();void perform('save');}}>
      <header><h2 id="settings-title">设置</h2>
        <button type="button" aria-label="关闭设置" onClick={close}><Icon name="close"/></button></header>
      <section>
        <h3>右侧助手</h3>
        <div className="bp-segments" role="group" aria-label="助手模式">
          <button type="button" aria-pressed={pi} onClick={()=>change({mode:'pi'})}>Pi 智能体</button>
          <button type="button" aria-pressed={!pi} onClick={()=>change({mode:'commands'})}>本地命令</button>
        </div>
        {pi?<><div className="bp-pair">
          <label>模型服务<select value={form.provider} onChange={e=>{
            const provider=e.target.value as Provider,[,baseUrl,api,list]=providers[provider];
            change({provider,baseUrl,api,model:list[0]||''});
          }}>{Object.entries(providers).map(([id,[label]])=><option key={id} value={id}>{label}</option>)}</select></label>
          <label>API 类型<select value={form.api} onChange={e=>change({api:e.target.value as Protocol})}>
            {Object.entries(protocols).filter(([id])=>local||form.provider==='custom'||id===preset[2]||form.provider==='openai'&&id==='openai-completions')
              .map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        </div>
        <label>服务地址<input autoComplete="off" readOnly={!local&&form.provider!=='custom'} value={form.baseUrl}
          onChange={e=>change({baseUrl:e.target.value.trim()})} placeholder="https://…/v1" spellCheck={false}/></label>
        <div className="bp-inline"><label>API 密钥{local?'（可选）':''}<input type="password" autoComplete="new-password"
          placeholder={stored?'已保存在本机，留空沿用':'仅保存在本机服务中'} value={key} onChange={e=>{change({});setKey(e.target.value.trim());}}/></label>
        {stored&&<button type="button" disabled={!!pending} onClick={()=>perform('clear')}>清除密钥</button>}</div>
        <div className="bp-inline"><label>模型选择<select value={form.model} onChange={e=>change({model:e.target.value})}>
          <option value="">手动填写</option>{choices.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
          <button type="button" disabled={!!pending} onClick={()=>perform('models')}>{pending==='models'?'获取中…':'获取模型'}</button></div>
        <label>模型名称<input value={form.model} onChange={e=>change({model:e.target.value.trim()})}
          placeholder="填写支持工具调用的模型 ID" autoComplete="off" spellCheck={false}/></label>
        <p>{local?'本机模型可读取当前工具的数据、操作、本页对话的摘要和最近问答。请使用可信的本机服务。':'默认发送你的输入、可用命令和状态标志。追问时可带上同一模型刚才的问答和它提出的操作。页面、操作结果和本机摘要不发送。请勿输入敏感内容。'}</p>
        {!local&&<label className="bp-mcp"><input type="checkbox" checked={!!form.sharePage}
          onChange={e=>change({sharePage:e.target.checked||undefined})}/>允许把页面正文、表格数据、文件名、参数、结果、本页摘要和最近问答发给所选外部模型。可能包含隐私数据。</label>}
        <div className="bp-test">
          <button type="button" disabled={!!pending} onClick={()=>perform('test')}>{pending==='test'?'测试中…':'测试连接'}</button>
          <span role="status">{status || '用空白测试页验证模型的工具调用能力。'}</span>
        </div></>:<p>输入“当前状态”或“可用操作”。不调用模型。</p>}
        <label>操作权限<select value={form.access} onChange={e=>change({access:e.target.value as McpAccess,mcpAccess:undefined})}>
          <option value="confirm">读取页面，操作前逐次确认</option><option value="direct">直接操作</option><option value="read">只读页面</option>
        </select></label>
        {form.access==='direct'&&<p>助手和已授权的本机 MCP 客户端可直接修改当前工作区、打开文件和导出。只允许可信的服务和客户端。可随时切回只读。</p>}
        <label className="bp-mcp"><input type="checkbox" checked={form.mcp} onChange={e=>change({mcp:e.target.checked})}/>允许本机 MCP 客户端访问当前工具</label>
        {form.mcp&&<><p>客户端可读取当前页的参数、数据预览、计算结果和操作列表。只连接可信的本机客户端。</p>
        <div className="bp-test"><button type="button" onClick={copyConfig}>复制 MCP 配置</button>
          <span>{mcpHint||'保存后就能连接，页面在后台也可以。'}</span></div></>}
        <McpSettings tool={tool} servers={form.servers??[]} onChange={servers=>change({servers:servers.length?servers:undefined})}/>
        {error&&<p role="alert">{error}</p>}
      </section>
      <footer><button type="button" onClick={close}>取消</button><button type="submit" disabled={!!pending}>保存设置</button></footer>
    </form>
  </dialog>;
}
