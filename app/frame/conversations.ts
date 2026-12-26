import { useEffect, useRef, useState } from 'react';
import {SHOWN} from '../shared/tools';

export interface ToolReceipt {
  server: string;
  name: string;
  input?: string;
  output: string;
  failed?: boolean;
}
export interface Message {
  id: string;
  tool: string;
  app: string;
  ask: string;
  text: string;
  time: number;
  receipts?: ToolReceipt[];
  continuation?: boolean;
  // Opaque reference to a private model exchange. No page content.
  modelRef?: string;
}
export interface Conversation {
  tool: string;
  compressedThrough?: string;
  id: string;
  title: string;
  pinned: boolean;
  archived: boolean;
  updated: number;
  messages: Message[];
  drafts: Record<string,string>;
}
const prefix = 'bioplatform:conversation:v1:';
const selected = 'bioplatform:currentConversation';
export const titleOf = (chat: Conversation) =>
  chat.title || chat.messages[0]?.ask.replace(/\s+/g,' ').slice(0,32) || Object.values(chat.drafts).find(Boolean)?.trim().slice(0,32) || '新对话';
const empty = (tool:string):Conversation => ({
  tool,
  id:crypto.randomUUID(), title:'', pinned:false, archived:false, updated:Date.now(), messages:[], drafts:{}
});
const saved = (chat:Conversation) => !!(chat.title || chat.messages.length || Object.values(chat.drafts).some(Boolean));
const string = (s:unknown) => typeof s === 'string';
function parse(key:string, source:string|null):Conversation|null {
  try {
    const c=JSON.parse(source || 'null');
    if (!c || (c.tool!==undefined&&!string(c.tool)) || !string(c.id) || prefix+c.id!==key || !string(c.title) || !Number.isFinite(c.updated)
      || !c.drafts || !Object.values(c.drafts).every(string) || !Array.isArray(c.messages)) return null;
    for (const m of c.messages) {
      if (![m.id,m.tool,m.app,m.ask,m.text].every(string) || !Number.isFinite(m.time)) return null;
      if (m.receipts) for (const r of m.receipts) {
        if (![r.server,r.name,r.output,r.input??''].every(string)) return null;
      }
    }
    return c;
  } catch { return null; }
}
// Before per-page chats, one transcript could hold several tools' messages.
// Split only mixed records. Write the extra parts first, keeping the original
// intact if storage fills up. Stable IDs make an interrupted split repeatable.
function separate(chat:Conversation, fallback:string) {
  const tools=new Set([...chat.messages.map(m=>m.tool),...Object.keys(chat.drafts).filter(k=>chat.drafts[k])]);
  if(!tools.size)tools.add(chat.tool||fallback);
  return [...tools].map((tool,i)=>({...chat,tool,
    id:i?chat.id+'~'+tool:chat.id,
    title:i?'':chat.title,
    messages:chat.messages.filter(m=>m.tool===tool),
    drafts:chat.drafts[tool]?{[tool]:chat.drafts[tool]}:{}
  }));
}

const selectionKey=(tool:string)=>selected+':'+tool;
function load(fallback:string) {
  const chats:Conversation[]=[];
  const current=new Map(SHOWN.map(({id})=>[id,empty(id)]));
  let warning='';
  try {
    const legacy=sessionStorage.getItem(selected);
    for (const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))) {
      const chat=parse(key,localStorage.getItem(key));
      if (!chat) {warning='部分历史记录无法读取，已保留原记录。';continue;}
      const parts=separate(chat,fallback);
      if(parts.length>1||!chat.tool){
        try{
          for(const part of parts.slice(1))localStorage.setItem(prefix+part.id,JSON.stringify(part));
          localStorage.setItem(key,JSON.stringify(parts[0]));
        }catch{warning='本机空间不足，未能分开保存旧对话。';}
      }
      for(const part of parts){
        if(chats.some(c=>c.id===part.id))continue;
        chats.push(part);
        const id=sessionStorage.getItem(selectionKey(part.tool))??localStorage.getItem(selectionKey(part.tool));
        if(!part.archived&&(id===part.id||(!id&&legacy===chat.id))){
          current.set(part.tool,part);
          sessionStorage.setItem(selectionKey(part.tool),part.id);
        }
      }
    }
  } catch { warning='浏览器存储不可用，对话只保留到本页关闭。'; }
  return {current,chats,warning};
}

// One store survives navigation. An asynchronous receipt can only change its
// originating conversation, never the newly visible one or a deleted entry.
export function useConversations(tool:string) {
  const [state,render]=useState(()=>load(tool));
  const ref=useRef(state);
  function update(chat:Conversation, select=false, remove=false, external=false) {
    const prev=ref.current;
    const chats=prev.chats.filter(c=>c.id!==chat.id);
    const keep=!remove && saved(chat);
    if (keep) chats.push(chat);
    const current=new Map(prev.current);
    const chosen=select||chat.id===current.get(chat.tool)?.id;
    if(chosen)current.set(chat.tool,chat.archived||remove?empty(chat.tool):chat);
    let warning=prev.warning;
    try {
      if (!external) {
        if (keep) localStorage.setItem(prefix+chat.id,JSON.stringify(chat));
        else localStorage.removeItem(prefix+chat.id);
      }
      if(chosen){
        const key=selectionKey(chat.tool),id=current.get(chat.tool)!.id;
        sessionStorage.setItem(key,id);
        if(!external)localStorage.setItem(key,id);
      }
    } catch { warning='无法更新本机记录。请检查浏览器存储空间和权限。'; }
    render(ref.current={current,chats,warning});
  }
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{
      if(e.key===null) { render(ref.current=load(tool)); return; }
      if(!e.key.startsWith(prefix))return;
      const chat=parse(e.key,e.newValue??e.oldValue);
      if(chat)for(const part of separate(chat,tool))update(part,false,!e.newValue,true);
    };
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[tool]);
  function change(id:string, edit:(chat:Conversation)=>Partial<Conversation>) {
    const {current,chats}=ref.current;
    const chat=current.get(tool)?.id===id?current.get(tool):chats.find(c=>c.tool===tool&&c.id===id);
    if(chat)update({...chat,...edit(chat),updated:Date.now()});
  }
  const current=state.current.get(tool)!;
  return {
    current,chats:state.chats.filter(c=>c.tool===tool),warning:state.warning,change,
    select:(chat:Conversation=empty(tool))=>update(chat,true),
    remove:(chat:Conversation)=>update(chat,false,true),
    fork:(through:number)=>update({...empty(tool),title:'分支 · '+titleOf(current),
      messages:current.messages.slice(0,through+1)},true)
  };
}
