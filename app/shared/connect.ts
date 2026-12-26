import {onlineDemo} from '../shared/edition.ts';
import { findHost, readColors, rememberOpen, wasOpen } from './bridge';
import type { MadeFile, Reply, ToolAction, ToolApi, ToolState } from './bridge';

export interface Action extends ToolAction {
  keywords?: string;
  /** Omit unavailable or manual-only commands from the agent's current menu. */
  agent?: boolean;
  run(): void | string | Promise<void | string>;
}
export interface Connection extends Pick<ToolApi,'operations'|'inspect'|'invoke'|'copilot'> {
  id: string;
  read(): Pick<ToolState,'subject'> & Partial<ToolState>;
  commands?(): readonly Action[];
  undo?(): void;
  take?(files: MadeFile[]): Promise<string>;
  setDark?(dark: boolean): void;
  say?(text: string): Reply | null | Promise<Reply | null>;
  panels?: { id: string; label: string; open(): void }[];
}
const clean = (s:string) => s.toLowerCase().replace(/^(?:请|帮我|麻烦|我想|能不能|执行)+|[，。？！、\s·:：…]|一下$/g,'');
export function matchActions(text:string, commands:readonly Action[]) {
  const q=clean(text);
  if (!q) return [];
  const rank=(s:string)=>{
    const term=clean(s);
    if(!term) return 0;
    if(term===q) return 4;
    if(term.length>=2 && q===('打开'+term)) return 3;
    return q.length>=2 && term.includes(q) ? 2 : term.length>=2 && q.includes(term) ? 1 : 0;
  };
  const hits=commands.map(c=>({c,score:Math.max(rank(c.label),...(c.keywords ?? '').split(/\s+/).map(rank))})).filter(x=>x.score);
  return hits.filter(x=>x.score===Math.max(...hits.map(h=>h.score))).slice(0,6);
}

function palette(dark:boolean, override:Record<string,string>={}) {
  const base=document.querySelector('bp-tools') ?? document.body;
  const colors:Record<string,string>={
    panel:dark?'#202226':'#fff',elev:dark?'#292c32':'#fff',ink:dark?'#f3f4f6':'#1c2330',
    text:dark?'#dde0e5':'#252c36',mute:dark?'#a4afbc':'#606b78',line:dark?'#343840':'#eaedf1',
    edge:dark?'#424853':'#dce0e7','hover-bg':dark?'#353941':'#f1f4f8',
    accent:dark?'#88bbfa':'#255bb3',inverse:dark?'#172232':'#fff',
    amber:dark?'#f4bf64':'#885514',error:dark?'#fc9898':'#b42525','font-sans':getComputedStyle(base).fontFamily
  };
  for(const [key,val] of Object.entries({...readColors(base),...override})) if(val?.trim()) colors[key]=val;
  return colors;
}

/** The page owns its data and commands. Only small display values go to the parent. */
export function connect(config:Connection) {
  const host=findHost();
  let open=wasOpen(), frame=0, disposed=false;
  function publish() {
    frame=0;
    if (!host || disposed) return;
    const data=config.read();
    const dark=data.dark ?? (document.documentElement.dataset.theme==='dark' || document.body.classList.contains('dark'));
    host.update(config.id, {
      facts:[],summary:[],question:null,canUndo:false,revision:0,busy:false,ownLook:!config.setDark,
      ...data,open,dark,colors:palette(dark,data.colors)
    });
  }
  function update(){
    if (disposed || frame) return;
    if (document.hidden) {
      frame=-1;
      queueMicrotask(publish);
    } else frame=requestAnimationFrame(publish);
  }
  // A frame queued just before a tab becomes hidden will not be delivered.
  const visibility=()=>{
    if(document.hidden&&frame>0){cancelAnimationFrame(frame);frame=0;update();}
  };
  document.addEventListener('visibilitychange',visibility);
  function setOpen(value:boolean) { open=value; rememberOpen(value); update(); }
  const toggle=()=>setOpen(!open);
  const commands=()=>{
    const actions=config.commands?.() ?? [];
    return onlineDemo ? actions.filter(a=>!['send-cells','send-summary','send-sigcurve','figsmith'].includes(a.id)) : actions;
  };
  async function run(id:string):Promise<Reply> {
    const c=commands().find(c=>c.id===id);
    if(!c) return {text:'当前页面没有这个操作。'};
    try {
      const msg=await c.run();update();
      return {text:msg || '已调用“'+c.label+'”，请在左边查看。'};
    } catch(e) {return {text:e instanceof Error ? e.message : '操作未完成。'};}
  }
  const api:ToolApi={
    actions:()=>commands().filter(c=>c.agent !== false).map(({id,label,note})=>({id,label,note})),
    panels:config.panels?.map(({id,label})=>({id,label})) ?? [],
    openNative(id){ config.panels?.find(p=>p.id===id)?.open(); },
    setOpen, setDark(value){config.setDark?.(value);update();},
    choose:()=>'', undo(){ if(config.read().canUndo) config.undo?.();update(); },
    copilot:config.copilot,take:config.take,operations:config.operations,inspect:config.inspect,invoke:config.invoke,run,
    async say(text) {
      if(onlineDemo&&/(?:送|传|发|导入|转到).*(?:统计|组图|sigcurve|figsmith)/i.test(text))
        return {text:'跨工具传送需要安装开发版。你可以先在当前工具中导出文件。'};
      const custom=await config.say?.(text);
      if(custom) return custom;
      if(/^(撤销|撤销上一步|回退|undo)$/.test(clean(text))) {
        if(!config.undo || !config.read().canUndo) return {text:'当前没有可撤销的操作。'};
        api.undo();return {text:'已调用撤销。'};
      }
      if(/^(?:打开|试用|看|看看|载入|加载)?(?:一个|一张)?(?:样例|示例|例子|演示)(?:图|数据|项目)?$/.test(clean(text))){
        const examples=api.actions().filter(c=>/示例|样例|演示/.test(c.label));
        if(examples.length===1) return run(examples[0].id);
        return examples.length ? {text:'要打开哪个示例？',choices:examples} : {text:'当前页面没有可以直接打开的示例。'};
      }
      const hits=matchActions(text,commands());
      if(hits.length===1 && hits[0].score>=3) return run(hits[0].c.id);
      if(/结果|状态|多少|当前文件|摘要|总结/.test(text)){
        const data=config.read();
        return {text:[data.subject,...(data.facts??[]).map(f=>[f.text,f.note].filter(Boolean).join(' ')),...data.summary??[]].filter(Boolean).join('\n')};
      }
      return {text:hits.length?'要执行哪一项？':onlineDemo?'请选择当前页面的操作。':'可以选择当前页面的操作，或在设置里启用 Pi 智能体。',
        choices:(hits.length?hits.map(h=>h.c):commands().slice(0,6)).map(({id,label})=>({id,label}))};
    },
  };
  const detach=host?.attach(config.id,api);
  const key=(e:KeyboardEvent)=>{
    if((e.metaKey||e.ctrlKey) && e.shiftKey && e.key.toLowerCase()==='a'){
      e.preventDefault();e.stopImmediatePropagation();if(!e.repeat) toggle();
    }
  };
  window.addEventListener('keydown',key,true);
  window.addEventListener('bp-assistant',toggle);
  document.addEventListener('change',update);
  const observer=new MutationObserver(update);
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-theme','disabled','hidden','aria-pressed']});
  update();
  return {setOpen,toggle,update,dispose(){
    disposed=true; document.removeEventListener('visibilitychange',visibility); observer.disconnect();cancelAnimationFrame(frame);
    window.removeEventListener('keydown',key,true);window.removeEventListener('bp-assistant',toggle);
    document.removeEventListener('change',update);detach?.();
  }};
}
