// Lets an MCP client see a tool page: a picture of it, and its text with a number on
// everything that can be operated. Passwords and keys are never read.

type Win = Window & typeof globalThis;
const winOf=(doc:Document)=>doc.defaultView as Win;
/** Pictures and coordinates share one scale, so a point on the picture is a point on the page. */
export const scaleOf=(win:Window)=>Math.min(1,1400/Math.max(win.innerWidth,win.innerHeight));

const SECRET=/密钥|密码|口令|令牌|验证码|password|passwd|passphrase|api.?key|access.?key|secret|token|one-time-code/i;
const KEYLIKE=/\b(?:sk|pk|rk|ghp|gho|github_pat|xox[bp]|AIza|hf)[-_][\w-]{12,}|\bAIza[\w-]{20,}/g;
const ASSIGNMENT=/(?:密钥|密码|口令|令牌|password|passwd|passphrase|api.?key|access.?key|secret|token)\s*[:：=]\s*\S+|\bBearer\s+\S+/gi;
export const redact=(s:string)=>s.replace(ASSIGNMENT,'（密钥已隐藏）').replace(KEYLIKE,'（密钥已隐藏）');
const clean=(s:string|null|undefined)=>redact((s??'').replace(/\s+/g,' ').trim());
const FIELD='input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox],[role=spinbutton]';

// An accessible label may wrap the field it describes. A dialog, a clickable
// table row or a heading can also contain a textarea or an editable secret.
function caption(el:Element|null|undefined):string{
  if(!el||el.matches(FIELD))return '';
  return captionChildren(el);
}
function captionChildren(el:Element):string{
  if(!el.querySelector(FIELD))return el.textContent??'';
  return [...el.childNodes].map(n=>n.nodeType===1?caption(n as Element):n.nodeType===3?n.textContent:'').join(' ');
}
function fieldName(el:Element){
  const i=el as HTMLInputElement;
  const by=el.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>caption(el.ownerDocument.getElementById(id))).join(' ');
  return el.getAttribute('aria-label')||by||caption(i.labels?.[0]);
}

const names=new WeakMap<Element,string>(), byName=new Map<string,WeakRef<Element>>();
let count=0;
export function nameOf(el:Element){
  let name=names.get(el);
  if(!name){name='e'+(++count);names.set(el,name);byName.set(name,new WeakRef(el));}
  return name;
}
export function byRef(name:string){
  const el=byName.get(name)?.deref();
  return el?.isConnected?el:undefined;
}

export function label(el:Element):string {
  const input=el as HTMLInputElement;
  if(secret(el))return '密码或密钥';
  return clean(fieldName(el)||caption(el)||el.getAttribute('title')||input.placeholder||input.name||caption(el.querySelector('title,[aria-label]'))).slice(0,120);
}
// Keep protecting the same node if a "show password" toggle changes its type.
const privateFields=new WeakSet<Element>();
export function secret(el:Element):boolean{
  let field=el.closest(FIELD)??el.closest('label')?.control;
  while(field){
    const i=field as HTMLInputElement;
    if(privateFields.has(i))return true;
    if(i.type==='password'||SECRET.test([fieldName(i),i.placeholder,i.name,i.id,i.autocomplete,i.title,
      i.getAttribute('aria-labelledby'),i.getAttribute('aria-describedby'),i.getAttribute('data-testid'),
      caption(i.labels?.[0]),caption(i.closest('label'))].join(' '))){
      privateFields.add(i);
      return true;
    }
    field=i.parentElement?.closest(FIELD);
  }
  return false;
}
const shown=(el:Element)=>el.checkVisibility({visibilityProperty:true,opacityProperty:false});

const CONTROL=FIELD+',button,a[href],summary,[draggable=true],'+
  ['button','tab','menuitem','menuitemcheckbox','menuitemradio','option','checkbox','switch','slider','link','combobox','treeitem','radio','textbox','spinbutton'].map(r=>'[role='+r+']').join(',');
const KIND:Record<string,string>={BUTTON:'按钮',A:'链接',SELECT:'下拉',TEXTAREA:'文本框',SUMMARY:'展开'};
function control(el:Element){
  if(secret(el))return '['+nameOf(el)+'] 密码或密钥（不读取）';
  const i=el as HTMLInputElement, tag=el.tagName, role=el.getAttribute('role');
  let kind=KIND[tag]??(role||'可操作'), value='';
  if(tag==='INPUT'){
    kind=({checkbox:'勾选',radio:'单选',file:'文件',range:'滑块',number:'数字',color:'颜色',button:'按钮',submit:'按钮'} as Record<string,string>)[i.type]??'输入框';
    value=/checkbox|radio/.test(i.type)?(i.checked?'已选':'未选'):i.type==='file'?(i.accept||'任意文件'):i.value;
    if(/range|number/.test(i.type)&&(i.min||i.max))value+='（'+i.min+' 到 '+i.max+'）';
  }else if(tag==='SELECT'){
    const s=el as HTMLSelectElement;
    value=(s.selectedOptions[0]?.label??'')+'，可选 '+[...s.options].slice(0,40).map(o=>o.label).join(' / ');
  }else if(tag==='TEXTAREA')value=i.value;
  else if(el.matches('[contenteditable]')){kind='可编辑文字';value=captionChildren(el);}
  const flags=[i.disabled||el.getAttribute('aria-disabled')==='true'?'不可用':'',
    ['aria-pressed','aria-selected','aria-checked','aria-expanded'].some(a=>el.getAttribute(a)==='true')||el.getAttribute('aria-current')?'当前':''].filter(Boolean);
  const title=el.matches('[contenteditable]')?clean(el.getAttribute('aria-label')):label(el);
  return '['+nameOf(el)+'] '+kind+' '+(title?'“'+title+'”':'')+(value?' = '+clean(value).slice(0,600):'')+(flags.length?'（'+flags.join('、')+'）':'');
}

const SKIP=new Set(['SCRIPT','STYLE','NOSCRIPT','TEMPLATE','LINK','META','HEAD','DEFS']);
/** Visible text in reading order. Tables come as rows, controls with the number used to operate them. */
export function readContent(doc:Document,{within,search='',from=0}:{within?:string;search?:string;from?:number}){
  const root=within?byRef(within):doc.body;
  if(!root||root.ownerDocument!==doc)throw Error('没有编号 '+within+'，页面已变化，请重新读取。');
  if(within&&secret(root))return {text:control(root),lines:1};
  const win=winOf(doc), scale=scaleOf(win), lines:string[]=[];
  let run='';
  const put=(line:string)=>{if(run){lines.push(run);run='';}if(line)lines.push(line);};
  const spot=(el:Element)=>{const r=el.getBoundingClientRect();return Math.round(r.width*scale)+'×'+Math.round(r.height*scale)+'，左上角 '+Math.round(r.left*scale)+','+Math.round(r.top*scale);};
  function walk(el:Element){
    if(SKIP.has(el.tagName.toUpperCase())||!shown(el)&&!/^(contents)$/.test(win.getComputedStyle(el).display))return;
    if(el.matches(CONTROL)){
      put(control(el));
      // A row or card can itself be clickable and still hold other controls.
      for(const inner of el.querySelectorAll(CONTROL))if(shown(inner)&&!(inner.tagName==='OPTION'))put('  '+control(inner));
      return;
    }
    if(el.tagName==='CANVAS')return put('['+nameOf(el)+'] 画布 '+spot(el));
    if(el.tagName==='IMG')return put('['+nameOf(el)+'] 图片 '+(clean((el as HTMLImageElement).alt)&&'“'+clean((el as HTMLImageElement).alt)+'” ')+spot(el));
    if(el.tagName.toLowerCase()==='svg'){
      const box=el.getBoundingClientRect(), words=[...el.querySelectorAll('text')].map(t=>clean(caption(t))).filter(Boolean);
      if(box.width*box.height>6000||words.length)put('['+nameOf(el)+'] 图形 '+spot(el)+(words.length?'，文字：'+words.join(' | ').slice(0,3000):''));
      return;
    }
    if(el.tagName==='TABLE'||el.getAttribute('role')==='grid'){
      put('['+nameOf(el)+'] 表格 '+spot(el));
      for(const row of el.querySelectorAll('tr,[role=row]')){
        if(!shown(row))continue;
        const cells=[...row.querySelectorAll('td,th,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]')].map(c=>{
          const inner=[...c.querySelectorAll(CONTROL)].filter(shown);
          return inner.length?inner.map(control).join(' '):clean(caption(c))+(c.matches('[role=gridcell],[tabindex]')?' ['+nameOf(c)+']':'');
        });
        if(cells.length)lines.push('  '+cells.join('\t'));
      }
      return;
    }
    const block=!/^(inline|contents)/.test(win.getComputedStyle(el).display);
    if(block)put('');
    if(/^H[1-6]$/.test(el.tagName)||el.getAttribute('role')==='heading')return put('# '+clean(caption(el)));
    if(el.matches('dialog,[role=dialog],[aria-modal=true]'))put('── 对话框 '+label(el).slice(0,60));
    for(const node of (el.shadowRoot??el).childNodes){
      if(node.nodeType===3){const text=clean(node.textContent);if(text)run+=(run?' ':'')+text;}
      else if(node.nodeType===1)walk(node as Element);
    }
    // Plain elements that a script made clickable.
    if(win.getComputedStyle(el).cursor==='pointer'&&(!el.parentElement||win.getComputedStyle(el.parentElement).cursor!=='pointer')&&!el.querySelector(CONTROL)){
      const own=run;run='';put('['+nameOf(el)+'] 可点击 “'+(own||label(el)).slice(0,120)+'”');
    }
    if(block)put('');
  }
  walk(root);put('');
  const q=search.trim().toLowerCase(), found=lines.filter(l=>!q||l.toLowerCase().includes(q))
    .flatMap(l=>l.length<23999?l:l.match(/[\s\S]{1,23000}/g)??[]);
  let size=0,to=from;
  while(to<found.length&&(size+=found[to].length+1)<24000)to++;
  return {text:found.slice(from,to).join('\n'),lines:found.length,...(to<found.length?{next:to}:{})};
}

// ---- Picture ----
const loaded=new Map<string,Promise<string>>();
function inline(url:string){
  if(url.startsWith('data:'))return Promise.resolve(url);
  const address=URL.parse(url);
  if(!address||address.origin!==location.origin||address.pathname.startsWith('/__bp/'))return Promise.resolve('data:,');
  let text=loaded.get(url);
  if(!text){
    text=fetch(url,{redirect:'error',credentials:'omit'}).then(r=>r.ok?r.blob():Promise.reject()).then(blob=>new Promise<string>((ok,no)=>{
      const reader=new FileReader();
      reader.onload=()=>ok(reader.result as string);reader.onerror=no;reader.readAsDataURL(blob);
    })).catch(()=>'data:,');
    if(!url.startsWith('blob:'))loaded.set(url,text);
  }
  return text;
}
async function styles(doc:Document){
  const fonts=new Set([...doc.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replace(/["']/g,'')+f.unicodeRange));
  const urls=new Set<string>();
  const absolute=(text:string,base:string)=>text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g,(all,a,b,c)=>{
    const raw=a??b??c;
    if(!raw||/^(data:|#)/.test(raw))return all;
    try{const url=new URL(raw,base).href;urls.add(url);return 'url("'+url+'")';}catch{return all;}
  });
  function read(sheet:CSSStyleSheet,base:string):string {
    if(sheet.disabled)return '';
    let rules:CSSRule[];
    try{rules=[...sheet.cssRules];}catch{return '';}
    const text=rules.map(rule=>{
      const inner=(rule as CSSImportRule).styleSheet;
      if(inner)return read(inner,inner.href??base);
      if(rule.type===5){
        const style=(rule as CSSFontFaceRule).style;
        const wide=style.getPropertyValue('unicode-range')||'U+0-10FFFF';
        if(!fonts.has(style.getPropertyValue('font-family').replace(/["']/g,'')+wide)&&!fonts.has(style.getPropertyValue('font-family').replace(/["']/g,'')+'U+0-10FFFF'))return '';
      }
      return absolute(rule.cssText,base);
    }).join('\n');
    const media=sheet.media?.mediaText;
    return media?'@media '+media+'{'+text+'}':text;
  }
  const base=doc.baseURI;
  let css=[...doc.styleSheets,...doc.adoptedStyleSheets].map(s=>read(s,s.href??base)).join('\n').replace(/:root\b/g,':is(html,.bp-)');
  const data=new Map(await Promise.all([...urls].map(async url=>[url,await inline(url)] as const)));
  for(const [url,text] of data)css=css.replaceAll('"'+url+'"','"'+text+'"');
  return css;
}

async function copy(doc:Document):Promise<HTMLImageElement> {
  // An inert document avoids re-running custom elements and loading remote
  // resources while creating a copy. Secret fields keep their size, never text.
  const win=winOf(doc), page=doc.documentElement, scratch=doc.implementation.createHTMLDocument();
  const twin=scratch.importNode(page,true);
  const pairs:[Element,Element][]=[], gone:Element[]=[], work:Promise<void>[]=[];
  (function match(a:Element,b:Element,shadow=false){
    if(shadow){
      const css=win.getComputedStyle(a);
      (b as HTMLElement).style.cssText=[...css].map(k=>k+':'+css.getPropertyValue(k)).join(';');
    }
    if(a.matches(FIELD)&&secret(a)){
      const css=win.getComputedStyle(a);
      b.replaceChildren();
      for(const attr of [...b.attributes])b.removeAttribute(attr.name);
      Object.assign((b as HTMLElement).style,{width:css.width,height:css.height,display:css.display,visibility:'hidden'});
      return;
    }
    pairs.push([a,b]);
    const x=(a.shadowRoot??a).children;
    if(a.shadowRoot)b.replaceChildren(...[...x].map(c=>scratch.importNode(c,true)));
    const y=b.children;
    for(let i=0;i<x.length;i++)match(x[i],y[i],shadow||!!a.shadowRoot);
  })(page,twin);
  const back=(el:Element,url:string)=>{
    (el as HTMLElement).style.background='url("'+url+'") 0 0 / 100% 100% no-repeat';
  };
  for(const [el,b] of pairs){
    const tag=el.tagName.toUpperCase(), html=el.namespaceURI?.endsWith('xhtml'), twinStyle=(b as HTMLElement).style;
    for(const {name,namespaceURI} of [...b.attributes])if(!/^[\w.-]+$/.test(name)&&!namespaceURI||/^on/.test(name))b.removeAttribute(name);
    if(/^(SCRIPT|LINK|STYLE|NOSCRIPT|TEMPLATE|META|TITLE)$/.test(tag)&&html){gone.push(b);continue;}
    if(html&&el!==page&&!el.checkVisibility()&&win.getComputedStyle(el).display==='none'&&!el.querySelector('symbol,linearGradient,filter,clipPath')){gone.push(b);continue;}
    if(el.scrollTop||el.scrollLeft){
      for(const child of b.children)(child as HTMLElement).style.translate=-el.scrollLeft+'px '+-el.scrollTop+'px';
      for(const [x,y] of pairs)if(el.contains(x)&&x!==el&&win.getComputedStyle(x).position==='sticky')(y as HTMLElement).style.translate=(y.parentElement===b?0:el.scrollLeft)+'px '+(y.parentElement===b?0:el.scrollTop)+'px';
    }
    for(const n of b.childNodes)if(n.nodeType===3&&n.nodeValue)n.nodeValue=redact(n.nodeValue);
    if(tag==='CANVAS'){
      const canvas=el as HTMLCanvasElement;
      if(canvas.width&&canvas.height)try{
        const box=el.getBoundingClientRect(), flat=document.createElement('canvas'), k=Math.min(1,2*Math.max(box.width,1)/canvas.width);
        flat.width=Math.max(1,Math.round(canvas.width*k));flat.height=Math.max(1,Math.round(canvas.height*k));
        flat.getContext('2d')!.drawImage(canvas,0,0,flat.width,flat.height);
        const css=win.getComputedStyle(el);
        Object.assign(twinStyle,{width:css.width,height:css.height});
        // The Mol* viewer resets the canvas background. Keep the rendered
        // WebGL frame as a real image in that viewport, underneath its UI.
        if(canvas.closest('.msp-viewport')){
          const image=scratch.createElement('img');
          image.style.cssText=twinStyle.cssText;
          image.src=flat.toDataURL();
          b.replaceWith(image);
        }else back(b,flat.toDataURL());
      }catch{ /* A picture from elsewhere cannot be read back. */ }
    }else if(tag==='IMG'){
      const img=el as HTMLImageElement, src=img.currentSrc||img.src;
      b.removeAttribute('srcset');b.removeAttribute('loading');
      if(src)work.push(inline(src).then(url=>b.setAttribute('src',url)));
    }else if(tag==='IMAGE'){
      const src=(el as SVGImageElement).href.baseVal;
      if(src&&!src.startsWith('data:'))work.push(inline(new URL(src,doc.baseURI).href).then(url=>{b.removeAttributeNS('http://www.w3.org/1999/xlink','href');b.setAttribute('href',url);}));
    }else if(tag==='IFRAME'){
      const inner=(el as HTMLIFrameElement).contentDocument;
      b.removeAttribute('src');b.removeAttribute('srcdoc');
      if(inner?.body)work.push(picture(inner).then(p=>back(b,p.url)).catch(()=>{}));
    }else if(tag==='INPUT'){
      const i=el as HTMLInputElement;
      if(/checkbox|radio/.test(i.type))b.toggleAttribute('checked',i.checked);
      else if(i.type!=='file')b.setAttribute('value',redact(i.value));
    }else if(tag==='TEXTAREA')b.textContent=redact((el as HTMLTextAreaElement).value);
    else if(tag==='OPTION')b.toggleAttribute('selected',(el as HTMLOptionElement).selected);
    if(html&&(el.matches('dialog:modal')||el.matches(':popover-open'))){
      const r=el.getBoundingClientRect();
      for(const [k,v] of Object.entries({position:'fixed',inset:'auto',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',
        margin:'0','box-sizing':'border-box','max-width':'none','max-height':'none',display:win.getComputedStyle(el).display,'z-index':'2147483647'}))twinStyle.setProperty(k,v,'important');
    }
  }
  const [css]=await Promise.all([styles(doc),...work]);
  for(const el of gone)el.remove();
  const sheet=scratch.createElement('style'), w=win.innerWidth, h=win.innerHeight;
  // A picture shows one instant. Whatever is mid-animation is shown where it is heading.
  sheet.textContent=css+'\n*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}';
  (twin.querySelector('head')??twin).prepend(sheet);
  const seen=(el:Element|null)=>{const c=el&&win.getComputedStyle(el).backgroundColor;return c&&!/, 0\)$|transparent/.test(c)?c:'';};
  Object.assign(twin.style,{display:'block',width:w+'px',height:h+'px',overflow:'hidden',background:seen(page)||seen(doc.body)||'#fff'});
  const xml=new XMLSerializer().serializeToString(twin).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${xml}</foreignObject></svg>`;
  return new Promise((ok,no)=>{
    const img=new Image();
    img.onload=()=>ok(img);img.onerror=()=>no(Error('这一页暂时拍不了图，请用 read_content 读取文字。'));
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  });
}
export async function picture(doc:Document,within?:string){
  const win=winOf(doc), scale=scaleOf(win), img=await copy(doc);
  const full={x:0,y:0,width:win.innerWidth,height:win.innerHeight};
  let part=full;
  if(within){
    const el=byRef(within);
    if(!el||el.ownerDocument!==doc)throw Error('没有编号 '+within+'，页面已变化，请重新读取。');
    const r=el.getBoundingClientRect(), x=Math.max(0,r.left), y=Math.max(0,r.top);
    part={x,y,width:Math.min(full.width,r.right)-x,height:Math.min(full.height,r.bottom)-y};
    if(part.width<1||part.height<1)throw Error('这个部分不在当前画面里，请先滚动过去。');
  }
  const zoom=within?Math.min(3,1400/Math.max(part.width,part.height)):scale;
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(part.width*zoom);canvas.height=Math.round(part.height*zoom);
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(zoom,zoom);ctx.drawImage(img,-part.x,-part.y,full.width,full.height);
  let url=canvas.toDataURL('image/png');
  if(url.length>1_400_000)url=canvas.toDataURL('image/jpeg',.88);
  return {url,width:canvas.width,height:canvas.height};
}
