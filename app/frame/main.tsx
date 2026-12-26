import {openExample} from '../pages/openExample';
import {onlineDemo} from '../shared/edition.ts';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { wasOpen, type Host, type Reply, type ToolApi, type ToolState } from '../shared/bridge';
import { TOOLS, rememberTool, requestedTool } from '../shared/tools';
import { Settings } from './Settings';
import { preferences, preferenceKey } from './agent';
import {useConversations} from './conversations';
import { Assistant } from './Assistant';
import { Mcp } from './Mcp';
import { useNativeTools } from './nativeTools';
import { reach } from './reach';
import { Home, Icon } from './Home';
import { initialTheme, applyTheme, preference } from './theme';
import './frame.css';

type Session = { api: ToolApi; state?: ToolState; sent?: string; synced?: boolean };
const projectName = document.title;
// The line in the middle of the bar. A stand-in until the user supplies the final wording.
const LINE = onlineDemo ? '在线体验 · 在助手里输入“当前结果”或点击“本页操作”' : projectName + '，把实验图像、流式、统计、分子和论文出图放在一个地方做完';
const tools: Record<string, Session> = {};
const frames: Record<string, HTMLIFrameElement | null> = {};
const available = (id: string) => TOOLS.some(t => t.id === id && t.ready);
const url = new URL(location.href);
const first = url.searchParams.get('tool') ?? '';
let generation=0;
let current = available(first) ? first : '';
let dark = initialTheme(url.searchParams);
document.documentElement.dataset.bpTheme = dark ? 'dark' : 'light';
url.searchParams.delete('tool');
if (first && !current) history.replaceState(null,'',url);
url.searchParams.delete('theme');
// Leave the original deep link (including the tool's own options) intact.
const pages = current ? [{ id: current, src: `./${current}/index.html${url.search}${url.hash}` }] : [];
const waiting: { id: string; go: () => void }[] = [];
let refresh = () => {};
let loadingError = '', arrival = '';

// These pages report their own mode through the assistant bridge.
// The other tools use screen styles.
const native = new Set(['sigcurve','flowcyto','pixelogy','figsmith','bondsmith','pstash','cytocount','cytoscape']);
function syncNative(id: string, t: Session) {
  if (!native.has(id) || !t.state) return;
  t.synced = t.state.dark === dark;
  if (id === 'cytoscape' && t.state.busy) return;
  if (!t.synced || (id === 'pixelogy' && t.state.ownLook)) t.api.setDark(dark);
}
function paint(id: string) {
  const doc = frames[id]?.contentDocument;
  if (doc) applyTheme(id,doc,dark);
}
function setDark(value: boolean) {
  const changed = value !== dark;
  dark = value;
  const mode = dark ? 'dark' : 'light';
  document.documentElement.dataset.bpTheme = mode;
  try { if (localStorage.getItem(preference) !== mode) localStorage.setItem(preference,mode); } catch {}
  if (!changed) return;
  const link = new URL(location.href);
  if (link.searchParams.has('theme')) {
    link.searchParams.set('theme',mode);
    history.replaceState(history.state,'',link);
  }
  for (const {id} of pages) {
    paint(id);
    if (tools[id]) syncNative(id,tools[id]);
  }
  refresh();
}
window.addEventListener('storage', e => {
  if (e.key === preference && (e.newValue === 'light' || e.newValue === 'dark')) setDark(e.newValue === 'dark');
});

function show(id: string) {
  if(current!==id) generation++;
  current = id;
  arrival = '';
  loadingError = '';
  if (id && !pages.some(p => p.id === id)) pages.push({id,src: `./${id}/index.html`});
  if (id) rememberTool(id);
  // Open or closed is one choice for the whole platform, also for a page that was left earlier.
  const kept = tools[id];
  if (kept?.state && kept.state.open !== wasOpen()) kept.api.setOpen(wasOpen());
  refresh();
}
function home() {
  history.replaceState(null,'',location.pathname);
  show('');
}
window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('tool') ?? '';
  show(available(id) ? id : '');
});

const host: Host = {
  attach(id, api) {
    if(id===current)generation++;
    tools[id] = { api };
    return () => { if (tools[id]?.api === api) { delete tools[id]; refresh(); } };
  },
  update(id, state) {
    const t = tools[id], sent = JSON.stringify(state);
    if (!t || t.sent === sent) return;
    const before = t.state;
    t.state = state;
    t.sent = sent;
    if (!before) {
      paint(id);
      const frame = frames[id];
      if (frame) frame.dataset.loaded = 'true';
    }
    if (native.has(id)) {
      if (!before || (id === 'cytoscape' && before.busy && !state.busy)) syncNative(id,t);
      else if (state.dark === dark) t.synced = true;
      else if (before.dark !== state.dark && t.synced) {
        if (id === current && !state.ownLook) setDark(state.dark);
        else syncNative(id,t);
      }
    }
    if (id === current) loadingError = '';
    refresh();
    for (const w of waiting.filter(w => w.id === id)) { waiting.splice(waiting.indexOf(w), 1); w.go(); }
  },
  async open(id) {
    if (!available(id)) throw new Error('接收工具尚未接入。');
    if (!current) history.pushState(null,'',`?tool=${id}`);
    else history.replaceState(null,'',`?tool=${id}`);
    show(id);
    if (!tools[id]?.state) await new Promise<void>((resolve,reject) => {
      const entry = { id, go: () => { clearTimeout(timer); resolve(); } };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        reject(new Error('工具未能在限定时间内就绪。'));
      }, 30000);
      waiting.push(entry);
    });
  },
  async give(id, files) {
    await host.open(id);
    const take = tools[id]?.api.take;
    if (!take) throw new Error(`“${TOOLS.find(t => t.id === id)?.name ?? id}”还不能接收文件。`);
    const reply=await take(files);
    if(current===id){arrival=reply;refresh();}
    return reply;
  },
};
(window as unknown as { bioplatform: Host }).bioplatform = host;
if (current) rememberTool(current);

function goTo(text: string): Promise<Reply> | Reply | null {
  if (/^(?:请|帮我)?(?:返回|回到?|打开)首页[。！!]?$/.test(text)) {
    home();
    return { text:'已返回首页。' };
  }
  const mode = /^(?:请|帮我)?(?:切换?到?|设为|换成|打开|开启)?(深色|浅色|黑夜|夜间|白天|亮色|暗色)(?:主题|模式)?[。！!]?$/.exec(text);
  if (mode || text === '切换主题') {
    setDark(mode ? /深色|黑夜|夜间|暗色/.test(mode[1]) : !dark);
    return { text:dark ? '已切换到深色模式。' : '已切换到浅色模式。' };
  }
  const asked = requestedTool(text);
  const tool = TOOLS.find(t => t.name === asked || t.app.toLowerCase() === asked || t.id === asked);
  if (!tool) return null;
  if (!tool.ready) return { text: `“${tool.name}”（${tool.app}）还没有接入。` };
  return host.open(tool.id).then(() => ({ text: `已打开“${tool.name}”。` }));
}

function launch(id: string) {
  void host.open(id).catch(err => {
    if (current === id) { loadingError = err.message; refresh(); }
  });
}

function Frame() {
  const [, tick] = useState(0);
  const [settings, configure] = useState(preferences);
  const [editing, edit] = useState(false);
  useEffect(() => {
    const sync = (e:StorageEvent) => { if(e.key===preferenceKey || e.key===null) configure(preferences()); };
    window.addEventListener('storage',sync);
    return () => window.removeEventListener('storage',sync);
  }, []);
  refresh = () => tick(n => n + 1);
  // Before a page's own scripts run, so that it also works while the browser is behind another window.
  const shared = useRef(settings.mcp);
  shared.current = settings.mcp;
  useEffect(() => {
    if (!settings.mcp) return;
    reach(window);
    for (const frame of Object.values(frames)) reach(frame?.contentWindow);
  }, [settings.mcp]);
  const epoch=generation, tool=tools[current], info=TOOLS.find(t=>t.id===current);
  const store=useConversations(current||TOOLS.find(t=>t.ready)!.id);
  const previews=useRef(new Map<string,string>());
  const api = useNativeTools(info?.id,tool?.api,settings.mcp||settings.mode==='pi'&&!!settings.model);
  const active = current, here = TOOLS.find(t => t.id === active), ready = tools[active]?.state ? tools[active] : undefined;
  const askLabel = ready?.state?.open ? '收起助手' : '打开助手', themeLabel = dark ? '切换到浅色' : '切换到深色';

  useEffect(() => {
    const name = TOOLS.find(t => t.id === active)?.name;
    document.title = name ? name + ' · ' + projectName : projectName;
    frames[active]?.contentWindow?.focus();
  }, [active]);

  useEffect(() => {
    const pass = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), win = frames[current]?.contentWindow;
      if (document.querySelector('dialog[open]') || !win || !(e.metaKey || e.ctrlKey) || !(k === 'k' || (e.shiftKey && k === 'a'))) return;
      e.preventDefault(); win.focus();
      win.dispatchEvent(new (win as unknown as typeof window).KeyboardEvent('keydown', { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }));
    };
    window.addEventListener('keydown', pass);
    return () => window.removeEventListener('keydown', pass);
  }, []);

  return <>
    <Home projectName={projectName} active={!active} dark={dark} setDark={setDark} open={launch} settings={()=>edit(true)}/>
    {!onlineDemo && editing && <Settings tool={active} settings={settings} close={()=>edit(false)} save={s=>{configure(s);edit(false);}}/>}
    {settings.mcp && !active && <Mcp tool="home" access={settings.access==='read'?'read':settings.mcpAccess ?? settings.access} busy={false} latest={()=>undefined} say={()=>({text:''})}/>}
    <div className="frame" inert={!active}>
      <header className="bp-bar">
        <button type="button" className="bp-return" aria-label="返回首页" title="返回首页" onClick={home}><Icon name="back"/>返回</button>
        <strong>{here?.name}</strong><span className="bp-app">{here?.app}</span>
        <p className="bp-line">{LINE}</p>
        <button type="button" className="mode-toggle" aria-label={themeLabel} title={themeLabel} onClick={() => setDark(!dark)}><Icon name={dark ? 'sun' : 'moon'}/></button>
        <button type="button" className="bp-assistant" aria-label={askLabel} title={askLabel + '（⇧⌘A）'} aria-pressed={!!ready?.state?.open} disabled={!ready}
          onClick={() => ready?.api.setOpen(!ready.state?.open)}><Icon name="panel"/>助手</button>
      </header>
      <div className="pages">
        {onlineDemo && active && !ready && !loadingError && <div className="demo-loading" role="status">正在打开{here?.name}示例…</div>}
        {pages.map(p => <iframe key={p.id} ref={el => { frames[p.id] = el; if (shared.current) reach(el?.contentWindow); }}
          src={p.src} onLoad={e => {
            paint(p.id);
            if(onlineDemo&&e.currentTarget.contentDocument)openExample(p.id,e.currentTarget.contentDocument);
            if (shared.current) reach(e.currentTarget.contentWindow);
            e.currentTarget.dataset.loaded = 'true';
          }} title={TOOLS.find(t => t.id === p.id)!.name}
          inert={p.id !== active} allow="clipboard-read; clipboard-write; fullscreen" />)}
        {loadingError && <p role="alert">{loadingError}</p>}
      </div>
      {info && tool?.state && api && <Assistant key={epoch} store={store} previews={previews} id={info.id} app={info.app} api={api} state={tool.state}
        active={active===info.id} settings={settings} configure={()=>edit(true)} arrival={arrival}
        changeAccess={access=>{
          const next={...settings,access,mcpAccess:undefined};
          localStorage.setItem(preferenceKey,JSON.stringify(onlineDemo?{access}:next));
          configure(next);
        }}
        latest={()=>generation===epoch && current===info.id && tools[current]?.api===tool.api ? tools[current].state : undefined}
        say={text => goTo(text) ?? tool.api.say(text)} />}
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<Frame />);
