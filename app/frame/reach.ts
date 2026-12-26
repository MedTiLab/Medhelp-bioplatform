// What an MCP client needs from a tool page and a browser normally keeps for a person at the
// screen: drawing while the tab is behind another window, file choosers and downloads.
// Everything passes straight through unless an errand is under way.
import {redact,secret} from './sight';

type Win = Window & typeof globalThis;
export interface Errand {
  signal:AbortSignal;
  /** Without a person confirming, the page's own questions, choosers and downloads come to us. */
  direct:boolean;
  accept:boolean;
  notes:string[];
  files:{name:string;blob:Promise<Blob>}[];
}
type Chooser = {accept:string;multiple:boolean;give:(files:File[])=>void};
interface Grip { frames:Map<number,FrameRequestCallback>; timers:Map<number,{at:number;go:()=>void}>; watched:Set<()=>void>; chooser?:Chooser }

const KEY=Symbol.for('bp-reach');
const grips=new Set<{win:Win;grip:Grip}>();
let errand:Errand|null=null;
let asked:(()=>void)|null=null;

// Timers in a covered tab run once a second at best. A worker's do not.
let clock:Worker|undefined, naps=0;
const sleeping=new Map<number,()=>void>();
export function nap(ms:number){
  if(!clock){
    const url=URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'],{type:'text/javascript'}));
    clock=new Worker(url);
    clock.onmessage=e=>{sleeping.get(e.data)?.();sleeping.delete(e.data);};
    URL.revokeObjectURL(url);
  }
  const id=++naps;
  return new Promise<void>(done=>{sleeping.set(id,done);clock!.postMessage([id,ms]);});
}

/** One turn of what the browser does on every frame, for pages it has stopped drawing. */
function turn(){
  for(const held of grips){
    const {win,grip}=held;
    if(win.closed||!win.document){grips.delete(held);continue;}
    if(!win.document.hidden)continue;
    const run=(go:()=>void)=>{try{go();}catch(e){win.setTimeout(()=>{throw e;});}};
    const now=win.performance.now();
    for(const [id,t] of [...grip.timers])if(t.at<=now){run(t.go);win.clearTimeout(id);}
    const frames=[...grip.frames];
    grip.frames.clear();
    for(const [id,cb] of frames){win.cancelAnimationFrame(id);run(()=>cb(now));}
    for(const look of grip.watched)run(look);
  }
}
export async function flush(turns=3){
  for(let i=0;document.hidden&&i<turns;i++){turn();await nap(25);}
}
export function begin(next:Errand){
  if(errand)throw Error('还有页面操作未完成。');
  errand=next;
  void (async()=>{while(errand===next){await nap(document.hidden?30:250);if(errand===next&&document.hidden)turn();}})();
}
export function end(done:Errand){if(errand===done){errand=null;asked=null;}}
/** Resolves when the page asks for a file, which would otherwise wait for a person for ever. */
export const chooserAsked=()=>new Promise<void>(done=>{asked=done;});

const gripOf=(win:Window)=>(win as unknown as Record<symbol,Grip|undefined>)[KEY];
export const waitingChooser=(win:Window)=>gripOf(win)?.chooser;
export function takeChooser(win:Window){
  const grip=gripOf(win),chooser=grip?.chooser;
  if(grip)grip.chooser=undefined;
  return chooser;
}

export function reach(target:Window|null|undefined){
  if(!target||gripOf(target))return;
  const win=target as Win;
  const grip:Grip={frames:new Map(),timers:new Map(),watched:new Set()};
  Object.defineProperty(win,KEY,{value:grip});
  grips.add({win,grip});
  const away=()=>!!errand&&win.document.hidden;

  const frame=win.requestAnimationFrame.bind(win), drop=win.cancelAnimationFrame.bind(win);
  win.requestAnimationFrame=cb=>{
    const id=frame(t=>{grip.frames.delete(id);cb(t);});
    grip.frames.set(id,cb);
    return id;
  };
  win.cancelAnimationFrame=id=>{grip.frames.delete(id);drop(id);};
  const later=win.setTimeout.bind(win) as (fn:()=>void,ms?:number)=>number, forget=win.clearTimeout.bind(win);
  win.setTimeout=((fn:TimerHandler,ms=0,...args:unknown[])=>{
    if(typeof fn!=='function'||!away())return (later as (...a:unknown[])=>number)(fn,ms,...args);
    const id=later(()=>go(),ms);
    const go=()=>{if(grip.timers.delete(id))fn(...args);};
    grip.timers.set(id,{at:win.performance.now()+ms,go});
    return id;
  }) as typeof win.setTimeout;
  win.clearTimeout=id=>{if(typeof id==='number')grip.timers.delete(id);forget(id);};
  const Watch=win.ResizeObserver;
  win.ResizeObserver=class extends Watch {
    #sizes=new Map<Element,string>(); #look:()=>void;
    constructor(tell:ResizeObserverCallback){
      const seen=(el:Element,box:DOMRectReadOnly)=>this.#sizes.set(el,box.width+'x'+box.height);
      super((entries,self)=>{for(const e of entries)seen(e.target,e.contentRect);tell(entries,self);});
      this.#look=()=>{
        const entries:ResizeObserverEntry[]=[];
        for(const [el,size] of this.#sizes){
          const css=win.getComputedStyle(el),n=(k:string)=>parseFloat(css.getPropertyValue(k))||0,svg=el.namespaceURI?.endsWith('svg');
          const outer=el.getBoundingClientRect(), box=svg&&'getBBox' in el&&el.tagName!=='svg'?(el as SVGGraphicsElement).getBBox():outer;
          const w=Math.max(0,box.width-(svg?0:n('padding-left')+n('padding-right')+n('border-left-width')+n('border-right-width')));
          const h=Math.max(0,box.height-(svg?0:n('padding-top')+n('padding-bottom')+n('border-top-width')+n('border-bottom-width')));
          const rect=new win.DOMRect(n('padding-left'),n('padding-top'),w,h);
          if(size===rect.width+'x'+rect.height)continue;
          seen(el,rect);
          const part=(inlineSize:number,blockSize:number)=>[{inlineSize,blockSize}], dpr=win.devicePixelRatio;
          entries.push({target:el,contentRect:rect,contentBoxSize:part(w,h),borderBoxSize:part(outer.width,outer.height),
            devicePixelContentBoxSize:part(Math.round(w*dpr),Math.round(h*dpr))} as unknown as ResizeObserverEntry);
        }
        if(entries.length)tell.call(this,entries,this);
      };
    }
    observe(el:Element,options?:ResizeObserverOptions){
      if(!this.#sizes.has(el))this.#sizes.set(el,'');
      grip.watched.add(this.#look);
      super.observe(el,options);
    }
    unobserve(el:Element){this.#sizes.delete(el);super.unobserve(el);}
    disconnect(){this.#sizes.clear();grip.watched.delete(this.#look);super.disconnect();}
  };

  // A 3D view is wiped once it reaches the screen, so there would be nothing left to look at.
  const context=win.HTMLCanvasElement.prototype.getContext as (...a:unknown[])=>unknown;
  win.HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,kind:string,options?:object){
    return context.call(this,kind,/webgl/.test(kind)?{...options,preserveDrawingBuffer:true}:options);
  } as typeof win.HTMLCanvasElement.prototype.getContext;

  // The browser only knows its own pointers.
  const body=win.Element.prototype, {setPointerCapture,releasePointerCapture,hasPointerCapture}=body;
  body.setPointerCapture=function(id){if(id===POINTER)held.set(win,this);else setPointerCapture.call(this,id);};
  body.releasePointerCapture=function(id){if(id===POINTER)held.delete(win);else releasePointerCapture.call(this,id);};
  body.hasPointerCapture=function(id){return id===POINTER?held.get(win)===this:hasPointerCapture.call(this,id);};

  const note=(text:string)=>errand?.notes.push(redact(text).slice(0,800));
  const {confirm,alert,prompt,open}=win;
  win.confirm=text=>{
    if(!errand?.direct)return confirm.call(win,text);
    note('页面询问：'+text+(errand.accept?'（已确定）':'（已取消。要继续请带 accept:true 重做）'));
    return errand.accept;
  };
  win.alert=text=>{if(errand?.direct)note('页面提示：'+text);else alert.call(win,text);};
  win.prompt=(text,value)=>{
    if(!errand?.direct)return prompt.call(win,text,value);
    note('页面要求输入：'+text+'（已取消，这个输入框只能由用户填写）');
    return null;
  };

  // Choosers
  const ask=(chooser:Chooser)=>{grip.chooser=chooser;asked?.();};
  const wait=(input:HTMLInputElement)=>ask({accept:input.accept,multiple:input.multiple,give:files=>fill(input,files)});
  const inputs=win.HTMLInputElement.prototype, press=win.HTMLElement.prototype.click;
  inputs.click=function(){if(errand?.direct&&this.type==='file')wait(this);else press.call(this);};
  const show=inputs.showPicker;
  if(show)inputs.showPicker=function(){if(errand?.direct&&this.type==='file')wait(this);else show.call(this);};
  const pick=win as unknown as {showOpenFilePicker?:(o?:{multiple?:boolean;types?:{accept:Record<string,string[]>}[]})=>Promise<unknown[]>;
    showSaveFilePicker?:(o?:{suggestedName?:string})=>Promise<unknown>};
  const choose=pick.showOpenFilePicker;
  let save=pick.showSaveFilePicker;
  if(choose)pick.showOpenFilePicker=options=>!errand?.direct?choose.call(win,options):new Promise(done=>ask({
    accept:(options?.types??[]).flatMap(t=>Object.values(t.accept).flat()).join(','),multiple:!!options?.multiple,
    give:files=>done(files.map(file=>({kind:'file',name:file.name,getFile:async()=>file,queryPermission:async()=>'granted',requestPermission:async()=>'granted'})))
  }));
  const directSave:NonNullable<typeof save>=async options=>{
    const job=errand;
    if(!job?.direct)return save?.call(win,options);
    const name=options?.suggestedName||'export';
    return {kind:'file',name,queryPermission:async()=>'granted',requestPermission:async()=>'granted',createWritable:async()=>{
      const parts:BlobPart[]=[];
      let finish:(b:Blob)=>void=()=>{},fail=()=>{};
      const blob=new Promise<Blob>((ok,no)=>{finish=ok;fail=()=>no(Error('页面没有写完这个文件。'));});
      blob.catch(()=>{});
      job.files.push({name,blob});
      const write=async(data:BlobPart|{type:string;data?:BlobPart})=>{
        const plain=typeof data==='string'||'size' in data||'byteLength' in data;
        const part=plain?data as BlobPart:(data as {data?:BlobPart}).data;
        if(part!==undefined)parts.push(part);
      };
      const close=async()=>finish(new Blob(parts));
      return Object.assign(new win.WritableStream({write,close,abort:fail}),{write,close,abort:async()=>fail(),seek:async()=>{},truncate:async()=>{}});
    }};
  };
  // Normal use must retain the browser's original function identity. Some
  // tools use that identity when choosing their automated download fallback.
  if(save&&Object.getOwnPropertyDescriptor(win,'showSaveFilePicker')?.configurable!==false)
    Object.defineProperty(win,'showSaveFilePicker',{configurable:true,enumerable:true,
      get:()=>errand?.direct&&save?directSave:save,
      set:(value:typeof save)=>{save=value;}
    });

  // Downloads
  const keep=(a:HTMLAnchorElement)=>{
    if(!errand?.direct||!a.href)return false;
    const url=new URL(a.href,win.location.href), data=/^(blob|data):$/.test(url.protocol);
    if(!data&&!a.hasAttribute('download'))return false;
    if(url.protocol!=='data:'&&(url.origin!==win.location.origin||url.pathname.startsWith('/__bp/'))){
      note('已阻止访问外部地址或平台接口。');
      return true;
    }
    const blob=win.fetch(a.href,{redirect:'error',credentials:'omit'}).then(r=>r.blob());
    blob.catch(()=>{});
    errand.files.push({name:a.download||decodeURIComponent(url.pathname.split('/').pop()||'')||'export',blob});
    return true;
  };
  const anchors=win.HTMLAnchorElement.prototype;
  anchors.click=function(){if(!keep(this))press.call(this);};
  anchors.dispatchEvent=function(e){return e.type==='click'&&!this.isConnected&&keep(this)||win.EventTarget.prototype.dispatchEvent.call(this,e);};
  win.addEventListener('click',e=>{
    if(!errand?.direct)return;
    const el=e.composedPath()[0] as Element;
    if(el.tagName==='INPUT'&&(el as HTMLInputElement).type==='file'){e.preventDefault();wait(el as HTMLInputElement);return;}
    const a=el.closest?.('a[href]') as HTMLAnchorElement|null;
    if(!a)return;
    if(a.hasAttribute('download')||/^(blob|data):/.test(a.href)){
      e.preventDefault();
      win.queueMicrotask(()=>keep(a)); // its own handler may only now fill in the address
    }else if(new URL(a.href,win.location.href).origin!==win.location.origin){
      e.preventDefault();note('没有打开外部网页。');
    }
  },true);
  win.open=(url,...rest)=>{
    if(!errand?.direct)return open.call(win,url,...rest);
    const address=String(url??'');
    if(address.startsWith('data:')||address.startsWith('blob:')&&URL.parse(address)?.origin===win.location.origin){
      const blob=win.fetch(address).then(r=>r.blob());blob.catch(()=>{});
      errand.files.push({name:'export',blob});
    }else note('没有打开新窗口。');
    return null;
  };
}

/** Puts files into a page's own file input, as if a person had chosen them. */
export function fill(input:HTMLInputElement,files:File[]){
  if(secret(input))throw Error('密码和密钥只能由用户自己填写。');
  const win=input.ownerDocument.defaultView as Win, box=new win.DataTransfer();
  for(const file of input.multiple?files:files.slice(0,1))box.items.add(file);
  input.files=box.files;
  for(const type of ['input','change'])input.dispatchEvent(new win.Event(type,{bubbles:true}));
}

export const POINTER=7001;
export const held=new WeakMap<Window,Element>();
