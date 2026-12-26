import {onlineDemo} from '../shared/edition.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {ToolAction} from '../shared/bridge';
import {guides} from '../shared/workflows';
import {Mcp} from './Mcp';
import {follow,phase,toolDoc} from './observe';
import {snapshot} from './agent';
import {useChat,type ChatProps} from './useChat';
import type {McpAccess} from '../shared/pi';
import {contextFor} from './context';
import {Glyph} from './ChatIcons';
import {titleOf,type Message} from './conversations';
import {ConversationList} from './ConversationList';
import './chat.css';

function Options({items,select}:{items:ToolAction[]; select:(item:ToolAction)=>void}) {
  const [query,filter]=useState('');
  const shown=items.filter(a=>(a.label+' '+phase(a.label)+' '+(a.note??'')).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="choices">
    <input aria-label="搜索本页操作" placeholder="搜索本页操作" value={query} onChange={e=>filter(e.target.value)}/>
    <div className="bp-options">
      {shown.map(a=><button type="button" key={a.id} onClick={()=>select(a)}><span>{a.label}</span><span>{a.note||phase(a.label)}</span></button>)}
      {!shown.length&&<p>没有匹配的操作。</p>}
    </div>
  </div>;
}

const sectionNames:Record<string,string>={
  samples:'样本',channels:'通道',plot:'主图',gates:'门和事件数',compensation:'补偿矩阵',proposals:'设门建议',layout:'组图',
  table:'当前表格',tables:'数据表',analysis:'分析设置',availableMethods:'可用方法',analyses:'分析',result:'计算结果',
  methods:'Methods',plots:'图形',rois:'选区',image:'图像',layers:'图层',measurements:'测量值',qc:'质控'
};
const pretty=(data:unknown)=>typeof data==='string'?data:JSON.stringify(data,null,2);
function PageInfo({id,state,api,active}:ChatProps){
  const [expanded,expand]=useState(false);
  const [page,inspect]=useState<ReturnType<typeof snapshot>>();
  useEffect(()=>{
    if(!expanded||!active||!state.open)return;
    const update=()=>inspect(snapshot(state,api,true));
    update();
    const interval=setInterval(update,1000);
    return ()=>clearInterval(interval);
  },[state,api,active,expanded]);
  const view=page?.view, details=page?.details;
  return <details className="view-info" onToggle={e=>expand(e.currentTarget.open)}>
    <summary>页面信息与可用方法</summary>
    {expanded&&<>
      <p>{guides[id]}</p>
      {view&&Object.entries({当前窗口:view.dialogs,已选:view.selected,页面标题:view.headings,参数:view.fields,暂不可用:view.disabled,最近调用:view.recent})
        .map(([group,items])=>!!items.length&&<p key={group}>{group} · {items.join('、')}</p>)}
      {page?.content&&<details><summary>可见正文、表格与控件</summary><pre>{page.content}</pre></details>}
      {details&&Object.entries(details).map(([key,value])=>value!=null&&sectionNames[key]&&
        <details key={key}><summary>{sectionNames[key]}</summary><pre>{pretty(value)}</pre></details>)}
      {details&&<details><summary>工作区详情</summary><pre>{pretty(details)}</pre></details>}
      {api.operations?.().map(o=><details key={o.name}><summary>{o.name}</summary><p>{o.description}</p><pre>{pretty(o.inputSchema)}</pre></details>)}
    </>}
  </details>;
}

function MessageActions({message,retry,edit,fork,remove,busy}:{
  message:Message;retry:()=>void;edit:()=>void;fork:()=>void;remove:()=>void;busy:boolean;
}){
  const [copy,setCopy]=useState('');
  async function copyReply(){
    try{await navigator.clipboard.writeText(message.text);setCopy('已复制');}
    catch{setCopy('复制失败');}
    setTimeout(()=>setCopy(''),1600);
  }
  return <div className="chat-tools">
    <button type="button" className="icon" aria-label="复制回复" title="复制回复" onClick={copyReply}><Glyph name="copy" size={14}/></button>
    <button type="button" className="icon" aria-label="编辑提问" title="编辑提问" onClick={edit}><Glyph name="new" size={14}/></button>
    <button type="button" className="icon" aria-label="重新发送" title="重新发送" disabled={busy} onClick={retry}><Glyph name="repeat" size={14}/></button>
    <button type="button" className="icon" aria-label="从这里新建分支" title="从这里新建分支" disabled={busy} onClick={fork}><Glyph name="fork" size={14}/></button>
    <button type="button" className="icon" aria-label="删除这一轮" title="删除这一轮" disabled={busy} onClick={remove}><Glyph name="trash" size={14}/></button>
    <small role="status">{copy||new Date(message.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</small>
  </div>;
}

export function Assistant(props:ChatProps) {
  const {id,app,api,state,active,settings,configure,latest,say}=props;
  const {store,previews,pending,selection,select,confirm,cancel,text,setText,send,sending,thinking,stop,notice,pi,readOnly,reset}=useChat(props);
  const chat=store.current, log=chat.messages;
  const context=useMemo(()=>contextFor(chat),[log,chat.compressedThrough]);
  const [arrival,showArrival]=useState('');
  useEffect(()=>{showArrival('');},[chat.id]);
  useEffect(()=>{showArrival(props.arrival);},[props.arrival]);
  useEffect(()=>{if(sending)showArrival('');},[sending]);
  const [accessError,report]=useState('');
  const [picked,setPicked]=useState<{question:string;option:string}|null>(null);
  const [done,setDone]=useState<{text:string;revision:number}|null>(null);
  const [menuOpen,setMenu]=useState(false), [history,list]=useState(false);
  const [deleting,remove]=useState('');
  const body=useRef<HTMLDivElement>(null), menuBox=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const q=state.question, choice=q && picked?.question===q.id ? picked.option : q?.options.find(o=>o.current)?.id;
  const focus=()=>requestAnimationFrame(()=>input.current?.focus({preventScroll:true}));
  const busy=!!sending;
  useEffect(()=>{
    const doc=toolDoc();
    if(active&&doc&&(pi||settings.mcp))return follow(doc);
  },[active,api,pi,settings.mcp]);
  const last=log.at(-1)?.id, stay=useRef(false);
  useEffect(()=>{
    if(stay.current){stay.current=false;return;}
    if(last||thinking||arrival)body.current?.scrollTo({top:body.current.scrollHeight});
    else body.current?.scrollTo({top:0});
  },[last,thinking,pending,history,state.open,chat.id,arrival]);
  useEffect(()=>{list(false);},[id]);
  useEffect(()=>{setDone(null);setPicked(null);},[id,state.subject]);
  useEffect(()=>{setMenu(false);remove('');},[api,active,settings,chat.id]);
  useEffect(()=>{
    if(!menuOpen)return;
    const away=(e:Event)=>{if(e instanceof KeyboardEvent?e.key==='Escape':!menuBox.current?.contains(e.target as Node))setMenu(false);};
    window.addEventListener('mousedown',away);window.addEventListener('keydown',away);window.addEventListener('blur',away);
    return ()=>{window.removeEventListener('mousedown',away);window.removeEventListener('keydown',away);window.removeEventListener('blur',away);};
  },[menuOpen]);
  const erase=()=>{
    reset();
    if(deleting==='chat'||deleting==='clear')for(const m of log)previews.delete(m.id);
    if(deleting==='chat')store.remove(chat);
    else if(deleting==='clear')store.change(chat.id,()=>({messages:[],drafts:{},compressedThrough:undefined}));
    else {
      stay.current=last===deleting;
      previews.delete(deleting);
      store.change(chat.id,c=>({
        messages:c.messages.filter(m=>m.id!==deleting),
        compressedThrough:c.compressedThrough===deleting?c.messages[c.messages.findIndex(m=>m.id===deleting)-1]?.id:c.compressedThrough
      }));
    }
    remove('');focus();
  };
  const confirmDelete=(turn:boolean)=><div role="alertdialog" aria-label="确认删除"
    className={turn?'delete-turn':'delete-chat'} onKeyDown={e=>{if(e.key==='Escape')remove('');}}>
    <p>{turn?'删除这一轮？':deleting==='chat'?'删除对话“'+titleOf(chat)+'”？':'清空当前对话和草稿？'}{!turn&&'删除后无法恢复。'}</p>
    <div className="bp-confirm">
      <button type="button" onClick={()=>remove('')}>取消</button>
      <button type="button" onClick={erase}>确认删除</button>
    </div>
  </div>;
  return (
    <aside className="ask" aria-label="助手" hidden={!state.open || !active || (state.nativePanelOpen&&!pending&&!busy)}>
      {history&&<ConversationList store={store} close={()=>{list(false);focus();}}/>}
      <div className="chat-pane" inert={history}>
      <header>
        <button type="button" className="icon" title="对话列表" aria-label="对话列表" disabled={busy} onClick={()=>{reset();list(true);}}><Glyph name="history"/></button>
        <strong className="chat-name" title={titleOf(chat)}>{titleOf(chat)}</strong>
        <button type="button" className="icon" title="新建对话" aria-label="新建对话" disabled={busy} onClick={()=>{store.select();focus();}}><Glyph name="new"/></button>
        <div className="menu" ref={menuBox}>
          <button type="button" className="icon" aria-label="更多" title="更多" aria-expanded={menuOpen} onClick={()=>setMenu(!menuOpen)}><Glyph name="more"/></button>
          {menuOpen&&<div role="menu">
            {!onlineDemo&&<button type="button" role="menuitem" onClick={()=>{setMenu(false);configure();}}>助手设置</button>}
            <button type="button" role="menuitem" disabled={busy||!!pending||!log.length} onClick={()=>{
              store.change(chat.id,()=>({compressedThrough:last}));setMenu(false);
            }}>压缩上下文</button>
            <button type="button" role="menuitem" disabled={busy||!log.length} onClick={()=>{remove('clear');setMenu(false);}}>清空对话</button>
            <button type="button" role="menuitem" disabled={busy} onClick={()=>{remove('chat');setMenu(false);}}>删除对话</button>
            {api.panels.map(p=><button key={p.id} type="button" role="menuitem" onClick={()=>{setMenu(false);api.openNative(p.id);}}>{p.label}</button>)}
          </div>}
        </div>
      </header>
      {(deleting==='chat'||deleting==='clear')&&confirmDelete(false)}
      <div className="talk" ref={body}>
        <div className="chat-context">
          <strong className="subject" title={state.subject}>{state.subject}</strong>
          <ul className="facts">{state.facts.map((f,i)=><li key={i} className={f.warn?'warn':undefined}><Glyph name={f.warn?'warn':'check'} size={13}/><span title={f.text}>{f.text}</span><span>{f.note}</span></li>)}</ul>
          <div className="say" aria-busy={state.busy}>{state.summary.map((line,i)=><p key={i}>{line}</p>)}</div>
          <PageInfo {...props}/>
        </div>
        {done && <div className="done"><Glyph name="check" size={14} /><span>{done.text}</span>{!readOnly && state.canUndo && state.revision === done.revision + 1 && <button type="button" onClick={() => { api.undo(); setDone(null); }}>撤销</button>}</div>}

        {q && (
          <section className="card">
            <div className="ask-head"><h2>{q.title}</h2><p>{q.why}</p></div>
            {q.options.map((o) => (
              <label key={o.id} className={o.id === choice ? 'on' : undefined}>
                <input type="radio" disabled={readOnly || state.busy} name={q.id} checked={o.id === choice} onChange={() => setPicked({ question: q.id, option: o.id })} />
                <span className="name">{o.name}</span><span className="value">{o.value}</span>
                {(o.left || o.right) && <span className="detail"><span>{o.left}</span><span>{o.right}</span></span>}
              </label>
            ))}
            <div className="act"><span>{readOnly?'当前为只读模式':q.hint}</span><button type="button" disabled={readOnly || state.busy} className="main" onClick={() => choice && setDone({ text: api.choose(q.id, choice), revision: state.revision })}>确定</button></div>
          </section>
        )}
        {log.map((m,i)=>{
          const action=pending?.message===m.id?pending:undefined;
          return <div className="turn" key={m.id}>
            {m.tool!==id&&<small>{m.app}</small>}
            {(!m.continuation||!i||log[i-1].ask!==m.ask)&&<p className="mine">{m.ask}</p>}
            {m.receipts?.map((r,k)=><details key={k} className="chat-receipt">
              <summary><Glyph name="plug" size={14}/><span>MCP · {r.name}</span><span>{r.failed?'失败':'已返回'}</span></summary>
              <small>{r.server}</small>
              {r.input&&<pre>{r.input}</pre>}
              {r.output!==m.text&&<pre>{r.output}</pre>}
            </details>)}
            {action?.automatic?<p role="status">正在调用 {action.label}…</p>:action?<div className="chat-proposal">
              <strong>{action.label}</strong>
              {action.note&&<p>{action.note}</p>}
              {action.operation&&<pre>{pretty(action.operation.args)}</pre>}
              {!!action.remaining.length&&<small>接下来 · {action.remaining.join('，再')}</small>}
              <div className="bp-confirm">
                <button type="button" disabled={busy} onClick={cancel}>取消</button>
                <button type="button" disabled={busy} className="main" aria-busy={busy} onClick={confirm}>确认执行</button>
              </div>
            </div>:<p className="chat-reply">{m.text}</p>}
            {previews.has(m.id)&&<img className="chat-preview" alt="操作结果预览" src={previews.get(m.id)}/>}
            {selection?.message===m.id&&!readOnly&&<Options items={selection.items} select={select}/>}
            {!action&&(deleting===m.id?confirmDelete(true):<MessageActions message={m} busy={busy} retry={()=>void send(m.ask,[],false)}
              edit={()=>{setText(m.ask);focus();}} fork={()=>{store.fork(i);focus();}} remove={()=>remove(m.id)}/>)}
          </div>;
        })}
        {arrival&&<p className="chat-arrival" role="status">{arrival}</p>}
        {thinking&&<div className="turn-pending"><p className="mine">{thinking}</p><p role="status">{sending}</p></div>}
      </div>
      {context.count>0&&<details key={chat.id} className="chat-summary">
        <summary>已压缩本页 {context.count} 轮上下文 · 查看摘要</summary>
        <p>本机摘录，原文仍在上方。{pi&&settings.provider!=='local'&&!settings.sharePage&&'外部模型未获准读取摘要。'}</p>
        <pre>{context.summary}</pre>
        {!!context.manual&&<button type="button" onClick={()=>store.change(chat.id,()=>({compressedThrough:undefined}))}>恢复自动压缩</button>}
      </details>}
      {(accessError||store.warning||notice)&&<p className="chat-warning" role="alert">{accessError||store.warning||notice}</p>}
      <div className="chat-composer">
        <form onSubmit={event=>{event.preventDefault();void send();}}>
          <textarea ref={input} rows={2} maxLength={pi&&settings.model?1200:60000} aria-label={`让助手操作 ${app}`}
            placeholder={onlineDemo?'试试“当前结果”或“本页操作”':!pi||!settings.model?'输入本页命令。问答请在设置中选择模型。':readOnly?'询问当前页面…':id==='flowcyto'?'描述主图、圈门或补偿要求…':id==='sigcurve'?'粘贴数据，或说出分析方法…':id==='figsmith'?'描述要画的图或粘贴表格…':'输入问题或操作要求…'}
            value={text} onChange={e=>setText(e.target.value)}
            onKeyDown={e=>{
              if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){
                e.preventDefault();if(!busy)void send();
              }
            }}/>
          {busy?<button type="button" className="chat-stop" title="停止" aria-label="停止" onClick={stop}><Glyph name="stop"/></button>
            :<button type="submit" className="main" aria-label="发送" title="发送" disabled={!text.trim()}><Glyph name="send" size={18}/></button>}
        </form>
        <div className="mode">
          {onlineDemo?<span>本地命令</span>:<button type="button" title="助手设置" onClick={configure} disabled={busy}>{pi&&settings.model?'Pi · '+settings.model:pi?'未选模型':'本地命令'}</button>}
          <select aria-label={onlineDemo?'助手权限':'助手和本机 MCP 权限'} title={onlineDemo?'设置本地命令的操作权限':'选择直接操作后，助手和已连接的本机 MCP 可直接修改页面、打开文件和导出'} value={settings.access} disabled={busy}
            onChange={e=>{
              try{props.changeAccess(e.target.value as McpAccess);report('');}
              catch{report('权限未更改，请检查浏览器存储空间和权限。');}
            }}>
            <option value="confirm">逐次确认</option>
            <option value="direct">直接操作</option>
            <option value="read">只读</option>
          </select>
          <button type="button" disabled={busy} onClick={()=>void send('本页操作',[],false,true)}>本页操作</button>
        </div>
      </div>
      </div>
      {settings.mcp&&active&&<Mcp tool={id} api={api} access={readOnly?'read':settings.mcpAccess??settings.access} busy={busy||history} latest={latest} say={say}/>}
    </aside>
  );
}
