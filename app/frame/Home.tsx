import {memo, useEffect, useRef, useState, type CSSProperties, type PointerEvent} from 'react';
import {GROUPS, HOME_TOOLS, SHOWN, TOOLS, recentTools, type ToolInfo} from '../shared/tools';
import {Backdrop} from './Backdrop';
import {onlineDemo} from '../shared/edition';
import './home.css';

const glyphs={
  settings:'M4 7h8m4 0h4M4 17h3m4 0h9M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  all:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  star:'M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z',
  recent:'M3 4v5h5M3.5 9a9 9 0 1 1 .9 8M12 7v5l3 2',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21',
  close:'M6 6l12 12M6 18 18 6',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon:'M20.8 14.5A9 9 0 0 1 9.5 3.2 9 9 0 1 0 20.8 14.5Z',
  license:'M6 3h9l4 4v14H5V3h1M14 3v5h5M9 12h6M9 16h5',
  more:'M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM20 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  menu:'M3 6h18M3 12h18M3 18h18',
  panel:'M4 4h16v16H4zM15 4v16',
  back:'M20 12H4m7-7-7 7 7 7',
  next:'M4 12h16m-7-7 7 7-7 7',
};
export function Icon({name,path}:{name?:keyof typeof glyphs;path?:string}){
  return <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d={path??(name&&glyphs[name])}/></svg>;
}
const FAVORITES='bioplatform:favorites';
function favorites():string[]{
  try {
    const list=JSON.parse(localStorage.getItem(FAVORITES)??'[]');
    // Hidden tools stay in the stored list, so a star comes back if the tool does.
    if(Array.isArray(list))return TOOLS.filter(t=>list.includes(t.id)).map(t=>t.id);
  } catch {}
  return [];
}
const COMMON='常用工具', MORE='更多工具';
const more=SHOWN.filter(t=>t.place==='more');
// The light on the cards follows the pointer, and the card under it leans a little.
function follow(e:PointerEvent<HTMLUListElement>){
  for(const card of e.currentTarget.children as HTMLCollectionOf<HTMLElement>){
    const box=card.getBoundingClientRect();
    card.style.setProperty('--x',e.clientX-box.left+'px');card.style.setProperty('--y',e.clientY-box.top+'px');
    if(!card.matches(':hover'))continue;
    card.style.setProperty('--lean-x',(.5-(e.clientY-box.top)/box.height)*7+'deg');card.style.setProperty('--lean-y',((e.clientX-box.left)/box.width-.5)*7+'deg');
  }
}
const count=(n:number)=> <span className="bp-count">{n}</span>;

export const Home = memo(function Home({projectName,active,dark,setDark,open,settings}:{projectName:string;settings:()=>void;active:boolean;dark:boolean;setDark:(dark:boolean)=>void;open:(id:string)=>void}) {
  const [section,select]=useState(COMMON);
  const [query,type]=useState('');
  const [stars,setStars]=useState(favorites);
  const [menu,setMenu]=useState(false);
  const [entering,setEntering]=useState(true);
  const input=useRef<HTMLInputElement>(null);
  const scroll=useRef<HTMLElement>(null);
  const currentScroll=useRef(0);
  const last=useRef<string>('');
  const recent=active ? recentTools('') : [];
  const starred=SHOWN.filter(t=>stars.includes(t.id));
  const options:[string,string,ToolInfo[]][]=[[COMMON,glyphs.all,HOME_TOOLS]];
  if(more.length)options.push([MORE,glyphs.more,more]);
  options.push(['我的收藏',glyphs.star,starred],['最近使用',glyphs.recent,recent]);
  const words=query.trim().toLowerCase().split(/\s+/);
  // A search from either list covers both, so nobody has to know where a tool is kept.
  const everywhere=(section===COMMON||section===MORE)&&!!query.trim(), front=section===COMMON&&!query.trim();
  const results=(everywhere?SHOWN:options.find(([label])=>label===section)![2]).filter(t=>words.every(word=>
    [t.name,t.app,t.id,t.description,t.group].join(' ').toLowerCase().includes(word)));
  function choose(value:string){
    select(value);type('');setMenu(false);
    if(scroll.current)scroll.current.scrollTop=0;
  }
  function toggleStar(id:string){
    const list=stars.includes(id)?stars.filter(x=>x!==id):[...stars,id];
    setStars(list);
    try { localStorage.setItem(FAVORITES,JSON.stringify(list)); } catch {}
  }
  // The cards rise in once per visit, not after every return from a tool.
  useEffect(()=>{
    const done=setTimeout(()=>setEntering(false),1100);
    return ()=>clearTimeout(done);
  },[]);
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{if(e.key===FAVORITES)setStars(favorites());};
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    if(!active)return;
    const key=(e:KeyboardEvent)=>{
      if(document.querySelector('dialog[open]'))return;
      if(((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k')||(e.key==='/'&&e.target!==input.current)){
        e.preventDefault();input.current?.focus();input.current?.select();
      }
      if(e.key==='Escape'){setMenu(false);type('');}
    };
    window.addEventListener('keydown',key);
    const view=scroll.current;
    if(view){
      view.scrollTop=currentScroll.current;
      view.querySelector<HTMLButtonElement>('[data-tool="'+last.current+'"]')?.focus({preventScroll:true});
    }
    return ()=>window.removeEventListener('keydown',key);
  },[active]);
  function launch(id:string){
    setMenu(false);
    currentScroll.current=scroll.current?.scrollTop??0;
    last.current=id;
    open(id);
  }
  const card=({id,name,app,icon,description,group}:ToolInfo,place:number)=>{
    const starred=stars.includes(id);
    return <li className="bp-card" key={id} style={{'--place':place} as CSSProperties} data-category={GROUPS.findIndex(g=>g===group)}>
      <button className="bp-open" type="button" onClick={()=>launch(id)} data-tool={id} aria-label={'打开'+name+' · '+app}>
        <span className="bp-pictogram"><Icon path={icon}/></span>
        <span className="bp-detail">
          <span className="bp-titling"><strong>{name}</strong><span>{group}</span></span>
          <span className="bp-desc">{description}</span>
          <span className="bp-app-name">{app}</span>
        </span>
      </button>
      <button type="button" className="bp-star" onClick={()=>toggleStar(id)}
        title={starred?'取消收藏':'收藏'} aria-label={(starred?'取消收藏':'收藏')+name} aria-pressed={starred}><Icon name="star"/></button>
    </li>;
  };
  const nav=options.map(([title,d,items])=>
    <button type="button" key={title} onClick={()=>choose(title)} aria-current={section===title?'page':undefined}>
      <Icon path={d}/><span>{title}</span>{count(items.length)}
    </button>);
  return <div className="bp-home" hidden={!active} data-drawer={menu} data-front={front} data-entering={entering}>
    <main ref={scroll} className="bp-catalog">
      <Backdrop active={active} dark={dark}/>
      {menu&&<button type="button" aria-label="收起导航" className="bp-scrim" onClick={()=>setMenu(false)}/>}
      <nav className="bp-nav" aria-label="工具列表">
        <button className="bp-brand" type="button" onClick={()=>choose(COMMON)}>
          <span className="bp-logo"><span>
          <img src="./medhelp.png" width="36" height="36" alt=""/>
          <svg viewBox="0 0 36 36" aria-hidden="true"><path pathLength="100" d="M-1 26h7l1-2 1.4 5.4L10 26h5l1-4.4 1.6 8 1.4-3.6h6l1.2-3.4 1.6 6 1-2.6H37"/></svg>
        </span></span>
          <span>{projectName}</span>
        </button>
        <div className="bp-menu">
          <div className="bp-links">{nav}</div>
          <div className="bp-foot">
            {onlineDemo?<a href="https://github.com/MedTiLab/Medhelp-bioplatform" target="_blank" rel="noopener">GitHub ↗</a>:
              <button type="button" className="bp-configure" onClick={()=>{setMenu(false);settings();}}><Icon name="settings"/>设置</button>}
            <a href="./licenses/" target="_blank" rel="noopener"><Icon name="license"/>开源许可</a>
            <div className="bp-mode" role="group" aria-label="主题">
              <button type="button" title="浅色" onClick={()=>setDark(false)} aria-pressed={!dark}><Icon name="sun"/><span>浅色</span></button>
              <button type="button" title="深色" onClick={()=>setDark(true)} aria-pressed={dark}><Icon name="moon"/><span>深色</span></button>
            </div>
          </div>
        </div>
        <button className="bp-drawer" type="button" aria-label="展开导航" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name="menu"/></button>
      </nav>
      <div className="bp-limit">
        <div className="bp-hero" inert={!front}><div>
          {onlineDemo ? <>
            <h1>生物学实验工具集合<br/><em>用示例图试一试</em></h1>
            <p>选择工具，直接打开可编辑的示例。助手支持本地命令，在线版不连接 AI 模型。</p>
          </> : <>
            <h1>从实验数据到论文图<br/><em>在一个地方做完</em></h1>
            <p>图像、流式、统计、分子和出图。都是开源工具，在你自己的电脑上运行。</p>
          </>}
        </div></div>
        <div className="bp-search">
          <i className="bp-beam" aria-hidden="true"/>
          <Icon name="search"/>
          <input type="search" aria-label="搜索工具" ref={input} spellCheck="false" autoComplete="off" value={query}
            onChange={e=>{type(e.target.value); if(scroll.current)scroll.current.scrollTop=0;}}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&results.length)launch(results[0].id);}}
            placeholder="搜索工具名称或用途"/>
          {query?<button type="button" aria-label="清空搜索" onClick={()=>{type('');input.current?.focus();}}><Icon name="close"/></button>:<kbd>{/Mac/.test(navigator.platform)?'⌘ K':'Ctrl K'}</kbd>}
        </div>
        <header className="bp-head">
          <h2>{everywhere?'搜索结果':section}</h2><span aria-live="polite">{results.length}</span>
        </header>
        <ul className="bp-grid" onPointerMove={follow} data-lead={results.length>3&&results.length%3===1}>{results.map(card)}</ul>
        {front&&onlineDemo&&<a className="bp-rest" href="https://github.com/MedTiLab/Medhelp-bioplatform#让-agent-帮你安装" target="_blank" rel="noopener">
          <strong>安装开发版</strong><span>使用全部 13 个工具，接入自己的 AI 模型</span><Icon name="next"/>
        </a>}
        {front&&more.length>0&&<button type="button" className="bp-rest" onClick={()=>choose(MORE)}>
          <strong>{MORE}</strong>{count(more.length)}<span>{more.map(t=>t.name).join('、')}</span><Icon name="next"/>
        </button>}
        {!results.length&&<div className="bp-empty">
          <Icon name={query?'search':section==='最近使用'?'recent':'star'}/>
          <strong>{query?'没有匹配的工具':section==='最近使用'?'还没有打开过工具':'还没有收藏工具'}</strong>
          <p>{query?'试试其他名称、英文名或用途。':section==='最近使用'?'打开过的工具会显示在这里。':'点击工具旁的星标，就能在这里找到它。'}</p>
          <button type="button" onClick={()=>choose(COMMON)}>查看常用工具</button>
        </div>}
      </div>
    </main>
  </div>;
});
