import {useEffect, useRef, useState} from 'react';
import {discover,maxMcpServers,maxMcpTools,validateServer,type McpEndpoint,type McpTool} from './mcpClient';
import {SHOWN} from '../shared/tools';
import './mcpSettings.css';

type Props = {tool:string;servers:McpEndpoint[]; onChange:(servers:McpEndpoint[])=>void};

function ServerRow({server,edit,change}:{
  server:McpEndpoint; edit:()=>void; change:(server?:McpEndpoint)=>void;
}) {
  const [tools,setTools]=useState<McpTool[]>();
  const [error,warn]=useState('');
  const [testing,setTesting]=useState(false);
  const [removing,setRemoving]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function test(){
    const ctrl=new AbortController();
    request.current=ctrl;
    setTesting(true);warn('');setTools(undefined);
    try {
      const result=await discover(server,ctrl.signal);
      if (!ctrl.signal.aborted) setTools(result);
    } catch (e) {
      if (!ctrl.signal.aborted) warn((e as Error).message);
    } finally {
      if (request.current===ctrl) setTesting(false);
    }
  }
  return <article aria-label={server.name}>
    <div className="mcp-heading"><strong>{server.name}</strong>
      <span>{SHOWN.find(t=>t.id===server.tool)?.app??'待指定页面'} · {server.enabled?'已启用':'已停用'}</span></div>
    <div className="mcp-address">{server.url}</div>
    <div className="mcp-buttons">
      {removing?<><button type="button" onClick={()=>setRemoving(false)}>取消删除</button>
        <button type="button" className="mcp-remove" onClick={()=>change()}>确认删除</button></>
      :testing?<button type="button" onClick={()=>request.current?.abort()}>停止测试</button>
      :<>
        {server.enabled&&<button type="button" onClick={test}>测试 MCP</button>}
        <button type="button" onClick={edit}>编辑</button>
        <button type="button" onClick={()=>change({...server,enabled:!server.enabled})}>{server.enabled?'停用':'启用'}</button>
        <button type="button" className="mcp-remove" onClick={()=>setRemoving(true)}>删除</button>
      </>}
    </div>
    {testing&&<p role="status">正在读取工具列表…</p>}
    {error&&<p role="alert">{error}</p>}
    {tools&&<>
      <p role="status">已连接，{tools.length===maxMcpTools?'仅列出前 '+maxMcpTools+' 项工具。':'发现 '+tools.length+' 项工具。'}</p>
      {!!tools.length&&<ul aria-label="MCP 工具列表">{tools.map(tool=>
        <li key={tool.name}><details>
          <summary><code>{tool.name}</code> {tool.description}</summary>
          <pre>{JSON.stringify(tool.inputSchema,null,2)}</pre>
        </details></li>)}</ul>}
    </>}
  </article>;
}

export function McpSettings({tool,servers,onChange}:Props) {
  const [draft,setDraft]=useState<McpEndpoint>();
  const [index,setIndex]=useState(-1);
  const [error,warn]=useState('');
  function edit(i:number){
    setDraft(servers[i]??{name:'',url:'',enabled:true,tool});
    setIndex(i);warn('');
  }
  function save(){
    if (!draft) return;
    try {
      const server=validateServer(draft);
      if(!SHOWN.some(t=>t.id===server.tool))throw Error('请选择使用此服务的页面。');
      if (servers.some((s,i)=>i!==index&&s.tool===server.tool&&(s.name===server.name||s.url===server.url)))
        throw Error('已添加同名或同地址的服务。');
      onChange(index<0?[...servers,server]:servers.map((s,i)=>i===index?server:s));
      setDraft(undefined);
    } catch (e) {warn((e as Error).message);}
  }
  return <div className="mcp-servers" role="group" aria-label="本机 MCP 服务">
    <div className="mcp-heading">
      <h3>本机 MCP 服务</h3>
      {!draft&&servers.length<maxMcpServers&&<button type="button" onClick={()=>edit(-1)}>添加服务</button>}
    </div>
    <p>只添加可信的本机 Streamable HTTP 服务。服务需允许本页跨域访问。更改在保存设置后生效。</p>
    {draft?<div className="mcp-editor" onKeyDown={event=>{
      if (event.key==='Enter'&&!event.nativeEvent.isComposing&&event.target instanceof HTMLInputElement) {
        event.preventDefault();save();
      }
    }}>
      <label>所属页面<select value={draft.tool??''} onChange={e=>setDraft({...draft,tool:e.target.value})}>
        <option value="">仅向指定页面提供工具</option>
        {SHOWN.map(t=><option key={t.id} value={t.id}>{t.name} · {t.app}</option>)}
      </select></label>
      <label>MCP 名称<input autoFocus autoComplete="off" maxLength={48} value={draft.name}
        ref={input=>{input?.setCustomValidity('请先完成或取消 MCP 服务编辑。');}}
        onChange={event=>{setDraft({...draft,name:event.target.value});warn('');}}/></label>
      <label>MCP 地址<input autoComplete="off" spellCheck={false} maxLength={512} value={draft.url}
        placeholder="http://127.0.0.1:8000/mcp"
        onChange={event=>{setDraft({...draft,url:event.target.value});warn('');}}/></label>
      {error&&<p role="alert">{error}</p>}
      <div className="mcp-buttons">
        <button type="button" onClick={()=>setDraft(undefined)}>取消编辑</button>
        <button type="button" onClick={save}>{index<0?'添加':'完成编辑'}</button>
      </div>
    </div>:servers.map((server,i)=>
      <ServerRow key={server.tool+':'+server.url+':'+server.enabled} server={server} edit={()=>edit(i)}
        change={next=>onChange(next?servers.map((s,j)=>j===i?next:s):servers.filter((_,j)=>j!==i))}/>
    )}
  </div>;
}
