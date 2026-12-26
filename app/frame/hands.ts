// Mouse and keyboard for an MCP client, on the tool page only. Points are pixels of the
// picture from sight.ts, numbers such as e12 come from its text.
import {byRef,label,scaleOf,secret,readContent,redact} from './sight';
import {POINTER,flush,held,nap} from './reach';

type Win = Window & typeof globalThis;
type Place={ref?:string;x?:number;y?:number};
export type Step=Place&{
  do:'click'|'type'|'press'|'choose'|'drag'|'hover'|'scroll'|'wait';
  text?:string;value?:string;key?:string;button?:'left'|'right';times?:number;hold?:string[];
  append?:boolean;enter?:boolean;to?:Place[];dx?:number;dy?:number;seconds?:number;
};
type Mods={shiftKey?:boolean;ctrlKey?:boolean;altKey?:boolean;metaKey?:boolean};
const modifiers=(keys:string[]=[]):Mods=>{
  const has=(re:RegExp)=>keys.some(k=>re.test(k)), mac=/Mac/.test(navigator.platform);
  return {shiftKey:has(/^shift$/i),altKey:has(/^(alt|option)$/i),ctrlKey:has(/^(ctrl|control)$/i)||!mac&&has(/^mod$/i),metaKey:has(/^(meta|cmd|command)$/i)||mac&&has(/^mod$/i)};
};

const over=new WeakMap<Window,Element>();
function check(el:Element){
  if(secret(el))throw Error('密码和密钥只能由用户自己填写。');
  return el;
}
function active(doc:Document){
  let el=doc.activeElement??doc.body;
  while(el.shadowRoot?.activeElement)el=el.shadowRoot.activeElement;
  return el as HTMLElement;
}
function at(doc:Document,x:number,y:number):Element {
  let el=doc.elementFromPoint(x,y);
  while(el?.shadowRoot){const inner=el.shadowRoot.elementFromPoint(x,y);if(!inner||inner===el)break;el=inner;}
  return el??doc.body;
}
function aim(doc:Document,place:Place){
  const win=doc.defaultView as Win, scale=scaleOf(win);
  if(!place.ref){
    if(typeof place.x!=='number'||typeof place.y!=='number')throw Error('请给出 ref，或同时给出 x 和 y。');
    const x=place.x/scale,y=place.y/scale;
    if(x<0||y<0||x>win.innerWidth||y>win.innerHeight)throw Error('坐标在画面外。');
    return {el:check(at(doc,x,y)),x,y};
  }
  const el=byRef(place.ref);
  if(!el||el.ownerDocument!==doc)throw Error('没有编号 '+place.ref+'，页面已变化，请重新读取。');
  check(el);
  let r=el.getBoundingClientRect();
  if(r.top<0||r.left<0||r.bottom>win.innerHeight||r.right>win.innerWidth){
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    r=el.getBoundingClientRect();
  }
  // With a ref, x and y count from its top left corner.
  const x=typeof place.x==='number'?r.left+place.x/scale:r.left+r.width/2, y=typeof place.y==='number'?r.top+place.y/scale:r.top+r.height/2;
  const modal=[...doc.querySelectorAll('dialog')].filter(d=>d.matches(':modal')).pop();
  if(modal&&!modal.contains(el))throw Error('“'+label(modal).slice(0,40)+'”窗口还开着，请先处理。');
  const top=check(at(doc,x,y));
  return {el:el.contains(top)?top:el,x,y};
}

function fire(el:Element,type:string,x:number,y:number,more:MouseEventInit={}){
  const win=el.ownerDocument.defaultView as Win, pointer=type.startsWith('pointer');
  const init={bubbles:!/enter$|leave$/.test(type),cancelable:!/enter$|leave$/.test(type),composed:true,view:win,clientX:x,clientY:y,screenX:x,screenY:y,...more};
  return el.dispatchEvent(pointer?new win.PointerEvent(type,{pointerId:POINTER,pointerType:'mouse',isPrimary:true,width:1,height:1,pressure:more.buttons?.5:0,...init}):
    new win.MouseEvent(type,init));
}
function move(doc:Document,x:number,y:number,more:MouseEventInit={}){
  const win=doc.defaultView!, el=held.get(win)??at(doc,x,y), last=over.get(win);
  if(el!==last){
    const line=(e?:Element|null)=>{const out:Element[]=[];for(let n=e;n;n=n.parentElement)out.push(n);return out;};
    const old=line(last?.isConnected?last:null), now=line(el);
    if(old.length)for(const kind of ['pointer','mouse']){
      fire(last!,kind+'out',x,y,{...more,relatedTarget:el});
      for(const e of old)if(!now.includes(e))fire(e,kind+'leave',x,y,{...more,relatedTarget:el});
    }
    for(const kind of ['pointer','mouse']){
      fire(el,kind+'over',x,y,{...more,relatedTarget:last??null});
      for(const e of now.reverse())if(!old.includes(e))fire(e,kind+'enter',x,y,{...more,relatedTarget:last??null});
      now.reverse();
    }
    over.set(win,el);
  }
  fire(el,'pointermove',x,y,{button:-1,...more});
  fire(el,'mousemove',x,y,more);
  return el;
}

const FOCUS='a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable=true]';
/** Focus also has to work, and be noticed, in a window that is not in front. */
function focusOn(doc:Document,el:HTMLElement|null){
  const win=doc.defaultView as Win, before=doc.activeElement as HTMLElement|null;
  if(before===el||!el&&(!before||before===doc.body))return;
  const heard=(target:HTMLElement,type:string,act:()=>void,pair:string,other:Element|null)=>{
    let real=false;
    const hear=()=>{real=true;};
    target.addEventListener(type,hear,{once:true,capture:true});act();target.removeEventListener(type,hear,true);
    if(!real)for(const [name,bubbles] of [[type,false],[pair,true]] as const)target.dispatchEvent(new win.FocusEvent(name,{bubbles,composed:true,relatedTarget:other}));
  };
  if(before&&before!==doc.body)heard(before,'blur',()=>before.blur(),'focusout',el);
  if(el)heard(el,'focus',()=>el.focus({preventScroll:true}),'focusin',before);
}

function down(el:Element,x:number,y:number,more:MouseEventInit){
  const mouse=fire(el,'pointerdown',x,y,more);
  if(mouse&&fire(el,'mousedown',x,y,more))focusOn(el.ownerDocument,el.closest<HTMLElement>(FOCUS));
  return mouse;
}
function up(el:Element,x:number,y:number,mouse:boolean,more:MouseEventInit){
  const win=el.ownerDocument.defaultView!, to=held.get(win)??at(el.ownerDocument,x,y);
  fire(to,'pointerup',x,y,{...more,buttons:0});
  if(mouse)fire(to,'mouseup',x,y,{...more,buttons:0});
  held.delete(win);
  return to;
}

async function click(doc:Document,step:Step){
  const {el,x,y}=aim(doc,step), right=step.button==='right', mods=modifiers(step.hold);
  const control=el.closest('button,input,select,textarea,[role]');
  if(control?.matches(':disabled,[aria-disabled=true]'))throw Error('“'+label(control)+'”现在不能点。');
  const base={...mods,button:right?2:0,buttons:right?2:1};
  move(doc,x,y,mods);
  for(let n=1;n<=Math.min(3,step.times??1);n++){
    const mouse=down(el,x,y,{...base,detail:n});
    if(right)fire(el,'contextmenu',x,y,base);
    await flush(1);
    // The page may have replaced what was pressed; a label or a covered input still counts.
    const to=up(el,x,y,mouse,{...base,detail:n});
    if(right)break;
    const target=el.isConnected?el:to;
    if(target.isConnected)fire(target,'click',x,y,{...base,buttons:0,detail:n});
    if(n===2)fire(target,'dblclick',x,y,{...base,buttons:0,detail:2});
  }
  return (right?'右键点击 ':(step.times??1)>1?'双击 ':'点击 ')+(label(control??el).slice(0,50)||Math.round(x)+','+Math.round(y));
}

function setValue(el:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement,value:string){
  const win=el.ownerDocument.defaultView as Win;
  const proto=el.tagName==='SELECT'?win.HTMLSelectElement:el.tagName==='TEXTAREA'?win.HTMLTextAreaElement:win.HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype,'value')!.set!.call(el,value);
}
async function type(doc:Document,step:Step){
  const win=doc.defaultView as Win, text=step.text??'';
  const selector='input,textarea,[contenteditable]:not([contenteditable=false])';
  const target=step.ref||typeof step.x==='number'?aim(doc,step).el:check(active(doc));
  const el=target.closest<HTMLElement>(selector)??active(doc).closest<HTMLElement>(selector);
  if(!el){for(const ch of text)await press(doc,ch);return '输入 '+text.slice(0,40);}
  check(el);
  if(el.matches(':disabled,[readonly]'))throw Error('“'+label(el)+'”现在不能输入。');
  focusOn(doc,el);
  if(/^(INPUT|TEXTAREA)$/.test(el.tagName)){
    const input=el as HTMLInputElement, next=(step.append?input.value:'')+text;
    if(/checkbox|radio|file|button|submit/.test(input.type))throw Error('这一项请用 click。');
    setValue(input,next);
    if(input.value!==next&&next)throw Error('“'+label(el)+'”不接受 '+text.slice(0,60)+'。');
    input.dispatchEvent(new win.InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:text}));
    input.dispatchEvent(new win.Event('change',{bubbles:true}));
  }else{
    const range=doc.createRange(), selection=win.getSelection()!;
    range.selectNodeContents(el);
    if(step.append)range.collapse(false);
    selection.removeAllRanges();selection.addRange(range);
    if(!doc.execCommand('insertText',false,text)&&text)throw Error('这里没能输入文字。');
  }
  if(step.enter){await flush(1);await press(doc,'Enter');}
  return '在“'+(label(el).slice(0,40)||'输入框')+'”输入 '+text.slice(0,60);
}

const CODES:Record<string,[string,number]>={Enter:['Enter',13],Escape:['Escape',27],Tab:['Tab',9],Backspace:['Backspace',8],Delete:['Delete',46],
  ArrowLeft:['ArrowLeft',37],ArrowUp:['ArrowUp',38],ArrowRight:['ArrowRight',39],ArrowDown:['ArrowDown',40],Home:['Home',36],End:['End',35],PageUp:['PageUp',33],PageDown:['PageDown',34],' ':['Space',32]};
async function press(doc:Document,combo:string){
  const win=doc.defaultView as Win, parts=combo.length>1?combo.split('+').map(s=>s.trim()):[combo];
  let key=parts.pop()||'+';
  key=({esc:'Escape',return:'Enter',space:' ',del:'Delete',left:'ArrowLeft',right:'ArrowRight',up:'ArrowUp',down:'ArrowDown'} as Record<string,string>)[key.toLowerCase()]??key;
  const mods=modifiers(parts), el=active(doc), plain=!mods.metaKey&&!mods.ctrlKey&&!mods.altKey;
  check(el);
  if(key.length>1){const known=Object.keys(CODES).find(k=>k.toLowerCase()===key.toLowerCase());if(known)key=known;else if(!/^F\d{1,2}$/i.test(key))throw Error('不认识按键 '+combo+'。');}
  else if(mods.shiftKey)key=key.toUpperCase();
  const [code,keyCode]=CODES[key]??[/[a-z]/i.test(key)?'Key'+key.toUpperCase():/\d/.test(key)?'Digit'+key:'',key.length===1?key.toUpperCase().charCodeAt(0):0];
  const init={key,code,keyCode,which:keyCode,bubbles:true,cancelable:true,composed:true,view:win,...mods};
  const send=(type:string)=>el.dispatchEvent(new win.KeyboardEvent(type,init as KeyboardEventInit));
  const go=send('keydown')&&(!plain||key.length>1&&key!=='Enter'||send('keypress'));
  if(go&&plain){
    const text=/^(INPUT|TEXTAREA)$/.test(el.tagName)&&!/checkbox|radio|button|submit|range/.test((el as HTMLInputElement).type), editable=text||el.isContentEditable;
    const input=el as HTMLInputElement;
    if(key==='Enter'&&!editable&&el.matches('button,a[href],summary,[role=button]')||key===' '&&el.matches('button,input[type=checkbox],input[type=radio],summary'))el.click();
    else if(key==='Enter'&&el.tagName==='INPUT'){input.dispatchEvent(new win.Event('change',{bubbles:true}));input.form?.requestSubmit();}
    else if(editable&&(key.length===1||key==='Enter'))doc.execCommand(key==='Enter'?'insertLineBreak':'insertText',false,key==='Enter'?undefined:key);
    else if(editable&&/^(Backspace|Delete)$/.test(key))doc.execCommand(key==='Delete'?'forwardDelete':'delete');
    else if(key==='Escape'){
      const dialog=[...doc.querySelectorAll('dialog')].filter(d=>d.matches(':modal')).pop();
      if(dialog?.dispatchEvent(new win.Event('cancel',{cancelable:true})))dialog.close();
    }else if(key==='Tab'){
      const list=[...doc.querySelectorAll<HTMLElement>(FOCUS)].filter(e=>e.tabIndex>=0&&!e.matches(':disabled')&&e.checkVisibility()&&!secret(e));
      focusOn(doc,list[(list.indexOf(el)+(mods.shiftKey?list.length-1:1))%list.length]??null);
    }
  }
  send('keyup');
  return '按 '+combo;
}

function choose(doc:Document,step:Step){
  const el=aim(doc,step).el.closest('select'), want=(step.value??step.text??'').trim();
  if(!el)throw Error('这不是下拉框，请用 click 打开再选。');
  if(el.disabled)throw Error('“'+label(el)+'”现在不能选。');
  const options=[...el.options], same=(f:(o:HTMLOptionElement)=>string)=>options.find(o=>f(o).trim().toLowerCase()===want.toLowerCase());
  const option=same(o=>o.label)??same(o=>o.value)??options.find(o=>want&&o.label.toLowerCase().includes(want.toLowerCase()));
  if(!option||option.disabled)throw Error('“'+label(el)+'”里没有“'+want+'”。可选：'+options.map(o=>o.label).join('、').slice(0,600));
  focusOn(doc,el);setValue(el,option.value);el.selectedIndex=option.index;
  const win=doc.defaultView as Win;
  for(const type of ['input','change'])el.dispatchEvent(new win.Event(type,{bubbles:true}));
  return '“'+label(el).slice(0,40)+'”选 '+option.label;
}

async function drag(doc:Document,step:Step,stop:()=>boolean){
  const win=doc.defaultView as Win, start=aim(doc,step), mods=modifiers(step.hold);
  const path=(step.to??[]).map(p=>aim(doc,p));
  if(!path.length)throw Error('拖动需要 to，写明拖到哪里。');
  const thing=start.el.closest('[draggable=true]'), box=thing&&new win.DataTransfer();
  const send=(el:Element,type:string,x:number,y:number)=>el.dispatchEvent(new win.DragEvent(type,{bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,dataTransfer:box,...mods}));
  let {x,y}=start, last:Element|null=null, dragging=false, released=false;
  const checkStopped=()=>{if(stop())throw Error('已停止拖动。');};
  try{
    move(doc,start.x,start.y,mods);
    const mouse=down(start.el,start.x,start.y,{...mods,button:0,buttons:1,detail:1});
    await flush(1);
    checkStopped();
    if(thing&&mouse)dragging=send(thing,'dragstart',start.x,start.y);
    for(const goal of path){
      const n=Math.min(40,Math.max(4,Math.ceil(Math.hypot(goal.x-x,goal.y-y)/12))), x0=x, y0=y;
      for(let i=1;i<=n;i++){
        checkStopped();
        const px=x, py=y;
        x=x0+(goal.x-x0)*i/n;y=y0+(goal.y-y0)*i/n;
        if(dragging){
          const el=at(doc,x,y);
          if(el!==last){send(el,'dragenter',x,y);if(last)send(last,'dragleave',x,y);last=el;}
          send(el,'dragover',x,y);
        }else move(doc,x,y,{...mods,buttons:1,movementX:x-px,movementY:y-py});
        await nap(6);
        if(i%4===0)await flush(1);
      }
    }
    await nap(40);await flush(1);
    checkStopped();
    if(thing&&dragging){if(last)send(last,'drop',x,y);send(thing,'dragend',x,y);}
    else{
      const to=up(start.el,x,y,mouse,{...mods,button:0,detail:1});
      // The browser follows a press and release on the same thing with a click.
      if(mouse&&to===start.el)fire(to,'click',x,y,{...mods,button:0,detail:1});
    }
    released=true;
    return '拖动到 '+Math.round(x*scaleOf(win))+','+Math.round(y*scaleOf(win));
  }finally{
    const captured=held.get(win);
    held.delete(win);
    if(!released){
      if(thing&&dragging)send(thing,'dragend',x,y);
      fire(captured??start.el,'pointercancel',x,y,{...mods,button:0,buttons:0});
    }
  }
}

function scroll(doc:Document,step:Step){
  const win=doc.defaultView as Win, {el,x,y}=aim(doc,step.ref||typeof step.x==='number'?step:{x:win.innerWidth/2*scaleOf(win),y:win.innerHeight/2*scaleOf(win)});
  const dx=step.dx??0, dy=step.dy??0;
  const go=el.dispatchEvent(new win.WheelEvent('wheel',{bubbles:true,cancelable:true,composed:true,view:win,clientX:x,clientY:y,deltaX:dx,deltaY:dy,...modifiers(step.hold)}));
  if(go)for(let e:Element|null=el;e;e=e.parentElement){
    const css=win.getComputedStyle(e), can=(o:string,room:number)=>room>1&&(/auto|scroll/.test(o)||e===doc.scrollingElement);
    if(dy&&can(css.overflowY,e.scrollHeight-e.clientHeight)||dx&&can(css.overflowX,e.scrollWidth-e.clientWidth)){e.scrollBy({left:dx,top:dy,behavior:'instant'});break;}
  }
  return '滚动 '+[dx,dy].join(',');
}

/** Waits until the page has stopped changing and is not busy. */
export async function settle(doc:Document,busy:()=>boolean,seconds=8,stop:()=>boolean=()=>false){
  const until=performance.now()+seconds*1000;
  let changed=performance.now();
  const watch=new MutationObserver(()=>{changed=performance.now();});
  watch.observe(doc,{subtree:true,childList:true,characterData:true,attributes:true});
  try{
    do{if(stop())return;await flush(1);await nap(40);}while(performance.now()<until&&(performance.now()-changed<160||busy()));
  }finally{watch.disconnect();}
}

export async function act(doc:Document,steps:Step[],busy:()=>boolean,stop:()=>boolean){
  const done:string[]=[];
  for(const step of steps){
    try{
      if(stop())throw Error('页面在等文件或已停止。');
      if(step.do==='click')done.push(await click(doc,step));
      else if(step.do==='type')done.push(await type(doc,step));
      else if(step.do==='press')done.push(await press(doc,step.key??step.text??''));
      else if(step.do==='choose')done.push(choose(doc,step));
      else if(step.do==='drag')done.push(await drag(doc,step,stop));
      else if(step.do==='scroll')done.push(scroll(doc,step));
      else if(step.do==='hover'){const {x,y}=aim(doc,step);move(doc,x,y);done.push('移到 '+Math.round(x)+','+Math.round(y));}
      else if(step.do==='wait'){
        const end=performance.now()+1000*Math.min(30,step.seconds??(step.text?15:1));
        const found=()=>!!step.text&&readContent(doc,{search:step.text}).lines>0;
        while(performance.now()<end&&!found()){
          if(stop())throw Error('已停止等候。');
          await flush(1);await nap(90);
        }
        if(step.text&&!found())throw Error('没有等到“'+step.text+'”。');
        done.push('等候');
      }else throw Error('不认识这种操作。');
    }catch(e){return {done:done.map(redact),error:'第 '+(done.length+1)+' 步没有做成：'+redact((e as Error).message)};}
    await settle(doc,busy,step.do==='wait'||step.do==='scroll'||step.do==='hover'?1:5,stop);
  }
  return {done:done.map(redact)};
}
