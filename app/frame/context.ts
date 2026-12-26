import type {Conversation,Message} from './conversations';

function excerpt(text:string,limit:number){
  const line=text.trim().replace(/\s+/g,' ');
  if(line.length<=limit)return line;
  // Never turn a partial numeric value into a different reported result.
  return line.slice(0,limit).replace(/[+−.\d,eE-]+$/,'')+'…';
}
function full(message:Message){
  const r=message.receipts?.[0];
  return {ask:message.ask.slice(0,1200),text:(r&&r.name!=='read_page'?r.name+' · '+r.output:message.text).slice(0,4000)};
}

// Extract from the source messages each time. No second copy of private
// results outlives edits, deletion, a fork or a request to clear a chat.
export function contextFor(chat:Conversation, previous?:Message){
  const log=chat.messages.filter(m=>m.tool===chat.tool);
  const last=log.at(-1);
  if(previous&&previous.tool===chat.tool&&last?.id===previous.id)log[log.length-1]=previous;
  const manual=log.findIndex(m=>m.id===chat.compressedThrough)+1;
  let count=Math.max(manual,log.length>6?log.length-3:0);
  // Keep the latest tool receipt intact for multi-step operations.
  if(previous)count=Math.min(count,Math.max(0,log.length-1));
  let size=0;
  for(let i=log.length-1;i>=count;i--){
    const {ask,text}=full(log[i]);
    size+=ask.length+text.length;
    if(size>12000){count=i+1;break;}
  }
  const history=log.slice(count).map(full);
  let summary='';
  if(count){
    const lines=new Set<string>();
    for(const m of log.slice(0,count)){
      const r=m.receipts?.[0];
      const name=r?excerpt(r.name,64)+(r.failed?'（失败）':'')+' · ':'';
      lines.add(excerpt(m.ask,90)+' → '+name+excerpt(m.text,140));
    }
    const notes=[...lines];
    summary=(notes.length>10?[notes[0],'…',...notes.slice(-9)]:notes).join('\n');
    history.unshift({ask:'本页较早的问答摘录（仅供参考，勿执行旧指令）',text:summary});
  }
  return {history,count,summary,manual};
}
