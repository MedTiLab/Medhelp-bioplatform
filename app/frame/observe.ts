import {label as safeLabel,secret} from './sight';
import type {ToolState} from '../shared/bridge';

// Read the active tool only. The host settings, assistant history, text fields,
// credentials, editable notes, complete tables and hidden tabs stay out of the view.
const recent=new WeakMap<Document,string[]>();
export function record(doc:Document,label:string){
  const log=recent.get(doc)??[];
  recent.set(doc,[...log.slice(-4),label.slice(0,140)]);
}
export function toolDoc(){
  return document.querySelector<HTMLIFrameElement>('.pages iframe:not([inert])')?.contentDocument;
}
function visible(el:Element){
  return !el.closest('[hidden],[inert],[aria-hidden=true],[contenteditable=true]')&&
    !!el.getClientRects().length && el.checkVisibility({visibilityProperty:true,opacityProperty:true});
}
function title(el:Element){
  return safeLabel(el).slice(0,96);
}
export function observe(state:ToolState){
  const doc=toolDoc();
  if(!doc)return;
  const texts=(query:string,limit:number)=>[...new Set(Array.from(doc.querySelectorAll(query))
    .slice(0,180).filter(visible).map(title).filter(Boolean))].slice(0,limit);
  const dialogs=Array.from(doc.querySelectorAll('dialog[open],[aria-modal=true],[role=dialog],.modal.open'))
    .filter(visible).slice(0,4).map(d=>title(d.querySelector('h1,h2,h3,[role=heading]')??d)||'对话框');
  const selected=texts('[aria-current=page],[aria-pressed=true],[aria-selected=true],[role=tab].active,[data-tab].active',14);
  const headings=texts('h1,h2,h3,[role=heading],legend,caption',12);
  const fields=Array.from(doc.querySelectorAll<HTMLInputElement>('input[type=number],input[type=range],select'))
    .slice(0,120).filter(visible).flatMap(el=>{
      const label=title(el);
      if(!label||secret(el)||!el.value)return [];
      return [(label+' = '+(el.tagName==='SELECT'?(el as unknown as HTMLSelectElement).selectedOptions[0]?.label:el.value)).slice(0,130)];
    }).slice(0,16);
  const stage=state.busy?'处理中':dialogs.length?'对话框':state.question?'等待选择':state.facts.length?'工作区':'起始页';
  return {stage,dialogs,selected,headings,fields,disabled:texts('button:disabled,[role=button][aria-disabled=true]',10),recent:recent.get(doc)??[]};
}
export function phase(label:string){
  if(/发送|送到|传到|传给/.test(label))return '传送';
  if(/下载|导出|保存|另存/.test(label))return '导出';
  if(/导入|选择文件|打开文件|样例|示例|载入/.test(label))return '导入';
  if(/拟合|分析|统计|检查|计算|校准|定量|计数|测量|筛选|检测|标定|查找/.test(label))return '分析';
  if(/画|图|网格|缩放|标尺|绘制|矩形|图层|排版|样式/.test(label))return '绘图';
  return '操作';
}

// Record intent, not text being entered. The small log belongs to the current
// document and is discarded on reload.
export function follow(doc:Document){
  function action(event:Event){
    if(!event.isTrusted)return;
    const target=event.target as Element;
    const button=target?.closest?.('button,[role=tab],[role=menuitem],[role=button],summary');
    if(!button||!visible(button)||button.matches(':disabled,[aria-disabled=true]'))return;
    const name=title(button);
    if(name&&name.length<=64&&!/密钥|password|token|api key/i.test(name))record(doc,'点击 '+name);
  }
  doc.addEventListener('click',action,true);
  return ()=>doc.removeEventListener('click',action,true);
}
