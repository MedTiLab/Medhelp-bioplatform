import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import { connect, type Action } from '../shared/connect';
import { findHost, readColors, type Fact, type MadeFile } from '../shared/bridge';

interface Project {
  hist: unknown[];
  effectiveDpi(): number;
  loadWarnings?: string[];
}
interface Gel extends Project {
  S: { file: { name:string; size:number; bits:number }; markers:unknown[]; lanes:unknown[] } | null;
  exposures?: { name:string; buffer:ArrayBuffer }[];
}
interface Blot extends Project {
  S: { blots:{ images:string[] }[]; rows:{ hidden?:boolean }[] } | null;
  images: Map<string, { name:string; src:File }>;
  curStep: number;
  projectName?: string;
}
const { App:gel, BApp:blot, UI } = window as unknown as {
  App?:Gel; BApp?:Blot;
  UI: { figLanes():number[]; load(files:File[]):Promise<void>; addFiles(files:File[]):Promise<void> };
};
const project = (blot || gel)!;
const button = (id:string) => document.getElementById(id) as HTMLButtonElement;
const shown = (id:string) => !!document.getElementById(id)?.getClientRects().length;
const text = (selector:string) => document.querySelector(selector)?.textContent?.trim() || '';
const checked = (id:string) => (document.getElementById(id) as HTMLInputElement)?.checked;
const ready = () => !!(blot ? blot.S?.rows.some(r => !r.hidden) : gel?.S?.file);
const busy = () => shown('busy') || shown('preflightDlg');
const label = blot ? '印迹图' : '凝胶图';

async function send() {
  const host = findHost();
  if (!host) return '请在平台中打开。';
  if (!ready()) return '请先完成成图预览。';
  if (busy()) return '请先完成左侧的操作。';
  if (!confirm('将把当前' + label + '的 SVG 放入“组图”画板，保留已有内容。继续吗？')) return '已取消。';
  const svg = button('btnSVG') as HTMLButtonElement & { bpSVG():Promise<File|undefined> };
  const file = await svg.bpSVG();
  if (!file) return '未通过导出检查，没有交给组图。';
  return host.give('figsmith', [{ name:file.name, bytes:new Uint8Array(await file.arrayBuffer()) }]);
}

function original({name, bytes}:MadeFile) {
  const png = /\.png$/i.test(name) && [137,80,78,71,13,10,26,10].every((b,i) => bytes[i] === b);
  const tiff = /\.tiff?$/i.test(name) && ((bytes[0] === 73 && bytes[1] === 73 && bytes[2] === 42 && bytes[3] === 0)
    || (bytes[0] === 77 && bytes[1] === 77 && bytes[2] === 0 && bytes[3] === 42));
  if (!png && !tiff) throw new Error('请提供原始 TIFF 或 PNG 文件。');
  return new File([bytes.slice()], name, { type:png ? 'image/png' : 'image/tiff' });
}
async function take(input:MadeFile[]) {
  if (busy()) throw new Error('请先完成' + label + '中的操作。');
  if (!input.length) throw new Error('没有收到文件。');
  const files = input.map(original);
  if (blot) {
    if (blot.S && !confirm('印迹图已有项目。将把图片添加到当前项目，继续吗？')) return '已取消。';
    await UI.addFiles(files);
    const loaded = blot.S?.blots.flatMap(b => b.images.map(id => blot.images.get(id)?.src));
    if (!files.every(f => loaded?.includes(f))) throw new Error('印迹图未能载入全部图片。');
  } else if (gel) {
    const before = gel.S;
    if (before && !confirm('新图将替换正在编辑的凝胶图。请先保存项目。继续吗？')) return '已取消。';
    await UI.load(files);
    const loaded = gel.S !== before && (files.length === 1
      ? gel.S?.file?.name === files[0].name && gel.S.file.size === files[0].size
      : files.every((f,i) => gel.exposures?.[i]?.name === f.name && gel.exposures[i].buffer.byteLength === f.size));
    if (!loaded) throw new Error('凝胶图未能载入全部图片。');
  } else throw new Error('页面还未就绪。');
  return label + '已载入 ' + files.map(f => f.name).join('、') + '。';
}

let previous:unknown, revision=0;
function read() {
  const last = project.hist.at(-1);
  if (last !== previous) { previous=last; revision++; }
  const facts:Fact[] = [];
  let subject = '还没有打开' + label;
  if (gel?.S?.file) {
    const {file,lanes,markers} = gel.S;
    subject = file.name;
    facts.push({text:lanes.length + ' 个加样孔', note:'出图 ' + UI.figLanes().length + ' 条泳道'},
      {text:markers.length + ' 个 Marker', note:file.bits + ' 位'});
    facts.push({text:'出图范围',note:text('#stRange')},{text:'图像角度',note:text('#imageAngleState')});
    if (text('#laneList .sel .idx')) facts.push({text:'当前泳道',note:text('#laneList .sel .idx')+' '+text('#laneList .sel .lane-name-link')});
  }
  if (blot?.S) {
    subject = blot.projectName || label;
    facts.push({text:blot.images.size + ' 张原图', note:blot.S.blots.length + ' 个图片组'},
      {text:'出图 ' + blot.S.rows.filter(row=>!row.hidden).length + ' 行', note:'第 ' + blot.curStep + ' 步'});
    if (shown('galleryDone')) facts.push({text:'当前操作',note:shown('tourOk')?'查看导览':'核对图片分组'});
    if (shown('next2')) facts.push({text:text('#stPieces'),note:text('#pieceList .view b')+' · '+text('#pieceList .view > span')});
    if (shown('quantPanel')) {
      const row=document.querySelector('#qTableWrap tr.sel');
      const target=document.querySelector<HTMLSelectElement>('#qRoiRow')!;
      const control=document.querySelector<HTMLSelectElement>('#qControl');
      const signals=[...(row?.querySelectorAll<HTMLElement>('td[data-lane]') ?? [])].map(cell=>cell.innerText.trim());
      facts.push({text:'定量方式',note:text('#qMethodBox .on b')},
        {text:'当前蛋白',note:target.value?'第 '+(target.selectedIndex+1)+' 行 · '+text('#qDetail .qd-h b')+' · '+text('#qDetail .qd-h span'):'未选择'},
        {text:'定量框',note:text('#qRoiSummary')},{text:'样本类型',note:text('#qSampleUnit option:checked')});
      if (control) {
        facts.push({text:'统一内参',note:control.value?'第 '+control.selectedIndex+' 行 · '+text('#qControl option:checked'):'未指定，无法计算比值',warn:!control.value});
      }
      if (signals.length) facts.push({text:'当前行逐道结果',note:signals.join('、')});
      if (shown('qChartBox')) facts.push({text:'定量图',note:text('#qPlotScope option:checked')+' · '+text('#qPlotStyle option:checked')});
    } else if (text('#rowList .sel .row-name-link')) {
      const index=[...document.querySelectorAll('#rowList .row-item')].findIndex(el=>el.classList.contains('sel'));
      facts.push({text:'选中蛋白行',note:'第 '+(index+1)+' 行 · '+text('#rowList .sel .row-name-link')+' · '+text('#rowList .sel .expo-chip')});
    }
  }
  if (ready() && !busy()) {
    const dpi = Math.round(project.effectiveDpi());
    if (Number.isFinite(dpi)) facts.push({text:'有效分辨率',note:dpi + ' dpi',warn:dpi < 300});
    facts.push({text:'成图尺寸',note:text('#figSize')},{text:'导出分辨率',note:text('#dpiTop option:checked')},
      {text:'泳道编号',note:checked('laneNumbers')?'显示':'隐藏'});
  }
  const colors = readColors(document.documentElement, {ink:'text',mute:'muted',elev:'panel',edge:'line','hover-bg':'bg',error:'danger',amber:'warn'});
  return { subject, facts, colors, revision, busy:busy(), canUndo:!busy() && !button('btnUndo').disabled,
    summary:[...(shown('quantPanel') ? [text('#qWarnBar'),text('#qPlotHint')] : [text('#coachText')]),
      shown('next2') ? text('#next2') : '',shown('preflightDlg')?'请先在左侧核对导出检查。':'',
      ...new Set(project.loadWarnings ?? [])].filter(Boolean) };
}

function choose(id:string,label:string):Action[] {
  const select=document.getElementById(id) as HTMLSelectElement;
  if (!select || select.disabled) return [];
  const row=id==='qRoiRow' || id==='qControl';
  return [...select.options].flatMap((option,i)=>!option.value || option.selected || option.disabled ? [] : [{
    id:id+'-'+(row?(id==='qControl'?i:i+1):option.value),
    label:label+(row?'第 '+(id==='qControl'?i:i+1)+' 行':option.text),note:row?option.text:undefined,
    run(){select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));},
  }]);
}

function commands(): Action[] {
  const click = (id:string,label:string,keywords?:string):Action => ({id,label,keywords,agent:!busy() && button(id)?.disabled===false,run() {
    if (busy() || button(id).disabled) return '请先完成左侧的操作。';
    button(id).click();
  }});
  const list = [click('fileInput',blot && project.S ? '添加图片' : '打开图片','打开文件 导入图片'),
    click('btnHistory','历史项目'), click('btnHelp','使用说明','帮助')];
  if (shown('btnHelpClose')) list.unshift(click('btnHelpClose','关闭使用说明'));
  if (blot && shown('tourOk')) return [click('tourOk','结束界面导览')];
  if (blot && shown('galleryDone')) return [click('galleryDone','确认当前图片分组并识别膜条')];
  if (blot && shown('quantPanel')) {
    const methods=[...document.querySelectorAll<HTMLInputElement>('#qMethodBox input[name=qm]:enabled:not(:checked)')];
    const scope=document.querySelector<HTMLSelectElement>('#qPlotScope')?.value;
    const chart=document.querySelector(scope==='current'?'#qTableWrap tr.sel .qnc':'#qTableWrap .qnc');
    return [click('qBack','返回成图'),...methods.map((radio):Action=>({
      id:'quant-'+radio.value,label:'定量方式改为'+radio.parentElement?.querySelector('b')?.textContent,
      note:radio.parentElement?.querySelector('small')?.textContent || '',run:()=>radio.click(),
    })),...choose('qRoiRow','选择定量蛋白'),...choose('qControl','统一内参设为'),...choose('qPlotScope','定量图范围设为'),...choose('qPlotStyle','定量图样式设为'),
      click('qPlotShow','预览定量图'),...(chart?[click('qPlotSVG','导出定量图 SVG'),click('qPlotPNG','导出定量图 PNG')]:[]),
      click('qCsv','导出定量结果 CSV'),click('qJson','导出定量结果 JSON')];
  }
  if (blot && project.S) {
    for (const id of ['next1','next2','next3','next4','skip4','btnRebuildGroup','btnMarkerFit']) {
      if (shown(id)) list.push(click(id,text('#'+id).replace(/\s*→$/,'')));
    }
    if (shown('rowList')) {
      document.querySelectorAll<HTMLElement>('#rowList .row-item').forEach((row,i)=>{
        list.push({id:'row-'+(i+1),label:'选中第 '+(i+1)+' 行蛋白框',note:row.querySelector('.row-name-link')?.textContent || '',run:()=>row.click()});
      });
    }
    if (ready() && !shown('next2')) list.push(click('btnQuantOpen','打开定量工作台'));
  }
  if (gel?.S) {
    list.push(click('btnDeskew','自动检测角度并转正'),click('btnRedetectCrop','框内重新识别泳道和 Marker'),
      click('btnAutoLanes','重新识别整块胶的泳道和 Marker，覆盖手动调整'),click('btnUncropped','导出未裁切图'));
    document.querySelectorAll<HTMLElement>('#laneList [data-pick]').forEach((lane,i)=>{
      list.push({id:'lane-'+(i+1),label:'选中第 '+(i+1)+' 条泳道',run:()=>lane.click()});
    });
  }
  if (ready() && !shown('next2')) {
    list.push(...choose('widthPreset','期刊栏宽设为 '),...choose('dpiTop','导出分辨率设为 '));
    for (const id of ['laneNumbers',blot?'border':'frame']) {
      const on=checked(id), name=id==='laneNumbers'?'泳道编号':'边框';
      list.push({id:id+(on?'-off':'-on'),label:(on?'隐藏':'显示')+name,run:()=>button(id).click()});
    }
  }
  if (!project.S) list.unshift(click('btnDemo','打开示例','看看示例 样例'));
  else list.unshift(click('btnSaveProj','保存项目'),click('btnRedo','重做'));
  if (ready()) list.unshift({id:'figsmith',label:'送到组图',keywords:'发到组图 传到组图 交给组图 送去组图',agent:!busy(),run:send},
    ...['PNG','TIFF','SVG','PPTX'].map(ext=>click('btn'+ext,'导出 '+ext,ext)),click('btnLog','导出处理日志'));
  return list;
}
const tool=blot?'blotfigure':'gelfigure';
const options=(id:string)=>{
  const field=document.querySelector<HTMLSelectElement>('#'+id);
  return field&&!field.disabled?[...field.options].filter(o=>!o.disabled&&o.value)
    .map(o=>({value:o.value,label:o.text,selected:o.selected})):[];
};
const quantFields=['qControl','qRoiRow','qPlotScope','qPlotStyle'] as const;
const settings=()=>blot&&shown('quantPanel')?quantFields:ready()&&!shown('next2')?['widthPreset','dpiTop'] as const:[];
const rows=()=>[...document.querySelectorAll<HTMLElement>(blot?'#rowList .row-item':'#laneList [data-pick]')];
connect({id:tool,read,commands,undo:()=>button('btnUndo').click(),take,
  ...editor(()=>({
    rows:rows().slice(0,80).map((r,i)=>({index:i+1,name:r.textContent?.trim().slice(0,120),selected:r.classList.contains('sel')})),
    settings:Object.fromEntries(settings().map(id=>[id,options(id)])),
    results:blot&&shown('quantPanel')?text('#qTableWrap').slice(0,4000):undefined
  }),()=>{
    if(!project.S||busy())return [];
    const fields=settings().filter(id=>options(id).length);
    return [
      ...(fields.length?[method(editorMethods[`${tool}_setting`],({field,value})=>{
          if(!fields.some(id=>id===field))throw Error('当前面板没有这个设置。');
          const option=options(field).find(o=>o.value===value);
          if(!option)throw Error('面板没有这个选项。');
          const select=document.getElementById(field) as HTMLSelectElement;
          select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
          if(select.value!==value)throw Error('选项没有生效。');
          return '已选择 '+option.label;
        })]:[]),
      ...(rows().length&&shown(blot?'rowList':'laneList')?[method(editorMethods[`${tool}_select`],({index})=>{
          const row=rows()[index-1];
          if(!row)throw Error('没有这个编号。');
          row.click();
          return '已选择第 '+index+(blot?' 行。':' 条泳道。');
        })]:[])
    ];
  })
});
