import {useLayoutEffect,useRef,useState} from 'react';
import {Glyph} from './ChatIcons';
import {titleOf,type Conversation,type useConversations} from './conversations';
import './conversationList.css';

type Action={id:string;kind:'menu'|'rename'|'remove'};
type Props={store:ReturnType<typeof useConversations>;close:()=>void};

function matches(chat:Conversation,query:string) {
  const has=(text:string)=>text.toLowerCase().includes(query);
  return !query || has(titleOf(chat)) || Object.values(chat.drafts).some(has)
    || chat.messages.some(m=>has(m.ask)||has(m.text)||has(m.app)
      || m.receipts?.some(r=>has(r.name)||has(r.output)||has(r.input??'')));
}

function when(updated:number){
  const date=new Date(updated);
  return date.toDateString()===new Date().toDateString()
    ?date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
    :date.toLocaleDateString('zh-CN',{month:'short',day:'numeric'});
}

export function ConversationList({store,close}:Props) {
  const [query,search]=useState('');
  const [archived,showArchive]=useState(false);
  const [action,setAction]=useState<Action>();
  const [title,edit]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const controls=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(action)controls.current?.scrollIntoView({block:'nearest'});
  },[action]);
  const filter=query.trim().toLowerCase();
  const rows=store.chats.filter(c=>!!c.archived===archived&&matches(c,filter))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updated-a.updated);
  const archiveCount=store.chats.filter(c=>c.archived).length;
  function open(chat?:Conversation){
    store.select(chat?.archived?{...chat,archived:false}:chat);
    close();
  }
  function reset(){
    setAction(undefined);
    input.current?.focus({preventScroll:true});
  }
  function rename(id:string){
    if (!title.trim()) return;
    store.change(id,()=>({title:title.trim()}));
    reset();
  }
  return <section className="chat-list" aria-label="对话列表" onKeyDown={e=>{
    if(e.key!=='Escape'||e.nativeEvent.isComposing)return;
    e.stopPropagation();e.preventDefault();
    if(action)reset();
    else if(query)search('');
    else close();
  }}>
    <header>
      <button type="button" className="icon" title="返回对话" aria-label="返回对话" onClick={close}><Glyph name="back"/></button>
      <h2>对话列表</h2>
      <button type="button" className="chat-new" onClick={()=>open()}><Glyph name="new" size={14}/>新建对话</button>
    </header>
    <label className="chat-search">
      <Glyph name="search" size={15}/>
      <input type="search" ref={input} autoFocus aria-label="搜索对话" placeholder="搜索标题和对话内容"
        value={query} onFocus={()=>setAction(undefined)} onChange={e=>search(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&rows.length===1&&!archived)open(rows[0]);}}/>
    </label>
    <div className="chat-tabs">
      {[false,true].map(value=>{
        const label=value?'已归档':'最近对话';
        return <button key={label} type="button" aria-label={label} aria-pressed={archived===value}
          onClick={()=>{showArchive(value);setAction(undefined);}}>
          {label}<span>{value?archiveCount:store.chats.length-archiveCount}</span>
        </button>;
      })}
    </div>
    {store.warning&&<p role="alert">{store.warning}</p>}
    <div className="chat-rows" key={String(archived)}>
      {!rows.length&&<div className="chat-empty"><Glyph name={filter?'search':'chat'} size={23}/>
        {filter?'没有匹配的对话':archived?'还没有归档的对话':'还没有对话'}</div>}
      {rows.map(chat=>{
        const {id,updated,pinned,messages}=chat;
        const name=titleOf(chat);
        const active=action?.id===id?action.kind:undefined;
        const draft=Object.values(chat.drafts).some(Boolean);
        const toggle=()=>setAction(active?undefined:{id,kind:'menu'});
        return <div className="chat-row" key={id} data-current={store.current.id===id}
          onContextMenu={e=>{if(active!=='rename'){e.preventDefault();setAction({id,kind:'menu'});}}}>
          {active==='rename'?<div className="chat-edit">
            <input aria-label="对话标题" value={title} maxLength={120} autoFocus onFocus={e=>e.target.select()}
              onChange={e=>edit(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)rename(id);}}/>
            <button type="button" className="icon" title="保存" aria-label="保存" disabled={!title.trim()} onClick={()=>rename(id)}><Glyph name="check"/></button>
            <button type="button" className="icon" title="取消" aria-label="取消" onClick={reset}><Glyph name="close"/></button>
          </div>:<>
            <button className="chat-open" type="button" title={name} aria-label={name} aria-current={id===store.current.id}
              onClick={()=>open(chat)}>
              <Glyph name={pinned?'pin':'chat'} size={15}/>
              <span className="chat-title">{name}</span>
              <span className="chat-meta">
                {archived?'恢复并打开':draft?'草稿':messages.at(-1)?.app}
                {!!messages.length&&' · '+messages.length+' 轮'}
              </span>
              <time title={new Date(updated).toLocaleString('zh-CN')}>{when(updated)}</time>
            </button>
            <button className="icon chat-remove" type="button" title="删除对话" aria-label="删除对话"
              onClick={()=>setAction({id,kind:'remove'})}><Glyph name="trash" size={15}/></button>
            <button className="icon" type="button" title="对话操作" aria-label="对话操作"
              aria-expanded={!!active} onClick={toggle}><Glyph name="more"/></button>
          </>}
          {active==='menu'&&<div ref={controls} className="chat-actions" role="group" aria-label="管理对话">
            <button type="button" onClick={()=>{edit(name);setAction({id,kind:'rename'});}}>重命名</button>
            <button type="button" onClick={()=>{store.change(id,c=>({pinned:!c.pinned}));reset();}}>{pinned?'取消置顶':'置顶'}</button>
            <button type="button" onClick={()=>{store.change(id,()=>({archived:!archived}));reset();}}>{archived?'恢复':'归档'}</button>
            <button type="button" className="chat-delete" onClick={()=>setAction({id,kind:'remove'})}>删除</button>
          </div>}
          {active==='remove'&&<div ref={controls} className="chat-actions" role="group" aria-label="删除对话">
            <span>删除后无法恢复。</span>
            <button type="button" onClick={reset}>取消</button>
            <button type="button" className="chat-delete" onClick={()=>{store.remove(chat);reset();}}>确认删除</button>
          </div>}
        </div>;
      })}
    </div>
  </section>;
}
