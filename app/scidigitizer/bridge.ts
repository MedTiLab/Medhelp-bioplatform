import {onlineDemo} from '../shared/edition.ts';
import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import { connect, type Action } from '../shared/connect';
import { findHost, readColors } from '../shared/bridge';

type CsvButton = HTMLButtonElement & { bpCsv?: () => Promise<File | undefined> };
const pdfFrame = () => document.querySelector<HTMLIFrameElement>('#experimental-pdf-view:not([hidden])');
const inImage = () => Boolean(document.querySelector('main.app-shell:not([hidden])')) && !!document.querySelector('#workbench-file');
const value = (doc: Document, id: string) => doc.getElementById(id)?.textContent?.trim() ?? '';
const enabled = (doc: Document, id: string) => doc.querySelector<HTMLButtonElement>('#' + id + ':enabled');
const suggestions = () => [...document.querySelectorAll<HTMLButtonElement>('#color-suggestions:not([hidden]) [data-color-suggestion]:enabled')];
const paths = (doc:Document) => [...doc.querySelectorAll<HTMLInputElement>('#candidates input[data-path-id]')];
const computing = () => document.documentElement.dataset.computeBusy && document.documentElement.dataset.computeBusy !== 'idle';
const colors = () => ({
  ...readColors(document.documentElement, { elev: 'panel', mute: 'muted', edge: 'line', accent: 'blue', 'hover-bg': 'canvas', text: 'navy' }),
  'font-sans': getComputedStyle(document.documentElement).fontFamily, inverse: '#fff', amber: '#925419', error: '#ae2433',
});

function read() {
  const frame = pdfFrame(), pdf = frame?.contentDocument;
  const style = { colors: colors(), dark: false };
  if (frame && pdf) {
    const coordinates = pdf.querySelector<HTMLSelectElement>('#csv-mode')?.value;
    const limited = pdf.querySelector('#vector-limit:not([hidden])');
    const selected=paths(pdf).filter(item=>item.checked).map(item=>item.parentElement!.textContent);
    return {
      ...style, subject: value(pdf, 'filename') || '正在打开 PDF',
      facts: [
        { text: '页码', note: (pdf.querySelector<HTMLInputElement>('#page')?.value ?? '') + ' ' + value(pdf, 'page-count') },
        { text: '标定', note: value(pdf, 'calibration-status') },
        { text: 'CSV 坐标', note: coordinates === 'physical' ? '物理坐标' : '页面坐标', warn: coordinates === 'page' },
        ...(selected.length ? [{text:'选中路径',note:selected.slice(0,6).join('、')}] : []),
      ],
      summary: [
        value(pdf, 'candidate-summary') || value(pdf, 'status'), value(pdf, 'export-summary'),
        limited?.textContent?.trim() || '', enabled(pdf, 'csv') ? onlineDemo?'可以将选中的数据导出为 CSV。':'可以说“送到统计”，用当前选中的数据生成 CSV。' : '',
      ].filter(Boolean),
    };
  }
  if (inImage()) {
    const note = (id: string) => value(document, id);
    const blocked = document.querySelector('#export-status.blocked');
    const point = document.querySelector<HTMLElement>('.data-point-row.selected');
    const colors = suggestions();
    return {
      ...style, subject: note('workspace-title'), canUndo: !!enabled(document, 'undo-action'), busy:!!computing(),
      facts: [
        { text: '数据点', note: note('metric-points') }, { text: '已存曲线', note: note('metric-series') },
        { text: '观测覆盖', note: note('metric-coverage') },
        { text: '低置信度', note: note('metric-low-confidence'), warn: parseFloat(note('metric-low-confidence')) > 0 },
        { text: '绘图区', note:note('plot-status') }, { text:'标定',note:note('calibration-status') },
        { text: '追踪目标',note:colors.length ? colors.length+' 条候选曲线' : note('seed-status') },
        ...(point ? [{text:'当前点 '+point.querySelector('.point-list-index')?.textContent,note:point.title}] : []),
      ],
      summary: [note('quality-status'), note('export-status'), document.querySelector('#review-assistant:not([hidden])') ? note('review-region-status') : '',
        enabled(document, 'export-csv') ? onlineDemo?'可以将当前曲线导出为 CSV。':'可以说“送到统计”，按当前采样密度导入 CSV。' : blocked ? '' : note('mode-hint')].filter(Boolean),
    };
  }
  return { ...style, subject: '尚未打开文件', summary: ['打开 PDF 或图片，或说“试用示例图”。数据只在本机处理。'] };
}

async function sendCsv() {
  const host = findHost();
  if (!host) return '请在 BioPlatform 里打开取数。';
  const pdf = pdfFrame()?.contentDocument;
  const csv = (pdf ? enabled(pdf, 'csv') : inImage() && enabled(document, 'export-csv')) as CsvButton | null;
  if (!csv?.bpCsv) return pdf ? value(pdf, 'export-summary') || '请先选择数据。'
    : inImage() ? value(document, 'export-status') : '请先打开 PDF 或图片。';
  const coords = pdf?.querySelector<HTMLSelectElement>('#csv-mode')?.value === 'page' ? '页面坐标（pt），不是标定后的物理坐标' : '物理坐标';
  if (!confirm('将按当前设置把' + coords + '导出为 CSV。导入会换掉“统计”里打开的内容。继续吗？')) return '已取消发送。';
  try {
    const file = await csv.bpCsv();
    if (!file) return '取数没有生成 CSV，请检查标定和选中的曲线。';
    return await host.give('sigcurve', [{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
  } catch (error) {
    return '没有确认“统计”收到数据。' + (error instanceof Error ? error.message : '');
  }
}

const imageActions = {
  'auto-plot': '自动建议绘图区', 'select-plot': '手动框选绘图区', 'suggest-exclusions': '扫描图例',
  'pick-seed': '选择目标曲线', 'add-guide': '添加引导点', 'trace-curve': '重新追踪',
  'zoom-fit': '适应窗口', 'redo-action': '重做', 'export-csv': '导出 CSV', 'export-txt': '导出 TXT',
  'export-project': '保存项目', 'export-overlay': '导出叠加图 PNG',
  'save-series':'保存当前曲线，准备下一条','review-next':'查看下一处待复核区域',
  'undo-guide':'撤销上一个引导点','apply-saved-calibration':'将当前标定应用到选中的已存曲线',
};
const pdfActions = {
  crop: '框选子图', raster: '转为图片提取', previous: '上一页', next: '下一页',
  'select-recommended': '选中推荐曲线', 'deselect':'取消选择所有曲线', 'start-calibration': '开始标定', 'project-save': '保存项目',
  csv: '导出 CSV', svg: '导出 SVG', 'csv-details': '导出路径明细 CSV', 'project-csv': '导出所有子图 CSV',
};
function curveActions():Action[] {
  if (computing()) return [];
  const list:Action[] = suggestions().map((chip,i)=>({
    id:'trace-color-'+(i+1),label:'自动追踪第 '+(i+1)+' 条候选曲线',
    note:chip.title+' · '+chip.querySelector('span')?.style.background,
    run:()=>chip.click(),
  }));
  const count=document.querySelector<HTMLInputElement>('#trace-point-count:enabled');
  if (count && document.querySelector('#point-list .data-point-row')) {
    for (const n of ['100','200','500','1000']) if (n!==count.value) {
      list.push({id:'resample-'+n,label:'将当前曲线重采样为 '+n+' 点',note:'标记点只保留真实中心',run(){
        count.value=n;
        count.dispatchEvent(new Event('change',{bubbles:true}));
        if (count.value!==n) return '当前曲线实际保留 '+count.value+' 点，请核对左侧提示。';
      }});
    }
  }
  return list;
}
function pathActions(pdf:Document):Action[] {
  const crop=enabled(pdf,'crop') as (HTMLButtonElement & {bpFullPage?():void}) | null;
  const list:Action[]=paths(pdf).map((box,i)=>({
    id:'path-'+(i+1)+(box.checked?'-off':'-on'),label:(box.checked?'取消选中':'选中')+'第 '+(i+1)+' 条路径',
    note:box.parentElement!.textContent?.trim(),run:()=>box.click(),
  }));
  if (crop?.bpFullPage) list.unshift({id:'full-page',label:'将整页作为新子图提取矢量数据',run:crop.bpFullPage});
  const kind=pdf.querySelector<HTMLSelectElement>('#pdf-extract-kind:enabled');
  if (kind && crop) {
    const markers=kind.value!=='markers';
    list.push({id:markers?'extract-markers':'extract-paths',label:markers?'改为提取标记中心':'改为提取曲线路径',run(){
      kind.value=markers?'markers':'paths';kind.dispatchEvent(new Event('change',{bubbles:true}));
    }});
  }
  return list;
}
function commands() {
  const pdf = pdfFrame()?.contentDocument, image = inImage();
  const root = pdf || document;
  const actions = pdf ? pdfActions : image ? imageActions : { 'workbench-demo': value(document, 'workbench-demo') || '试用示例图' };
  return [
    { id: 'open-file', label: '打开文件', keywords: '打开图片 打开PDF 导入文件', run: () => document.getElementById('workbench-file')?.click() },
    ...Object.entries(actions).map(([id, label]) => ({
      id, label, agent:!!enabled(root,id), run() {
        const button = enabled(root, id);
        if (!button) return '暂时不能' + label + '。' + (pdf ? value(pdf, 'export-summary') : value(document, 'export-status'));
        button.click();
      },
    })),
    ...(pdf ? pathActions(pdf) : image ? curveActions() : []),
    { id: 'send-sigcurve', label: '送到统计', keywords: '发送到统计 导入统计 发送 CSV SigCurve',
      agent:!!(pdf ? enabled(pdf,'csv') : image && enabled(document,'export-csv')), run: sendCsv },
  ];
}

const link = connect({
  ...editor(()=>({
    candidates:suggestions().map((chip,i)=>({index:i+1,title:chip.title,color:chip.querySelector('span')?.style.background})),
    resample:document.querySelector<HTMLInputElement>('#trace-point-count')?.value,
    points:[...document.querySelectorAll('#point-list .data-point-row')].slice(0,30).map(row=>row.textContent?.trim())
  }),()=>{
    if(!inImage()||computing())return [];
    const input=document.querySelector<HTMLInputElement>('#trace-point-count:enabled');
    return [
      ...(suggestions().length?[method(editorMethods.scidigitizer_trace,({index})=>{
        const chip=suggestions()[index-1];
        if(!chip)throw Error('没有这个候选颜色。');
        chip.click();
        return '已开始追踪 '+chip.title;
      })]:[]),
      ...(input&&document.querySelector('#point-list .data-point-row')?[method(editorMethods.scidigitizer_resample,({count})=>{
        input.value=String(count);input.dispatchEvent(new Event('change',{bubbles:true}));
        return '当前曲线 · '+value(document,'trace-point-count-summary');
      })]:[])
    ];
  }),

  id: 'scidigitizer', read, commands,
  undo: () => { if (inImage()) enabled(document, 'undo-action')?.click(); },
  say: async text => {
    if (/(?:送|传|发|导入|转到).*(?:统计|sigcurve)/i.test(text)) return { text: await sendCsv() };
    if (/(?:取了多少|多少个?点|能否导出|标定情况|数据点数|质量如何|提取结果)/.test(text)) {
      const state = read();
      return { text: [...('facts' in state ? state.facts ?? [] : []).map(f => f.text + ' ' + f.note), ...state.summary].join('\n') };
    }
    return null;
  },
});

// The PDF workbench is a separate same-origin iframe loaded only on demand.
// Changes there and key events do not bubble to the main tool document.
document.addEventListener('load', event => {
  const frame = event.target;
  if (!(frame instanceof HTMLIFrameElement) || frame.id !== 'experimental-pdf-view' || !frame.contentDocument) return;
  const pdf = frame.contentDocument;
  pdf.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault(); link.toggle();
    }
  });
  const observer = new MutationObserver(() => link.update());
  for (const id of ['filename', 'page-count', 'status', 'calibration-status', 'candidate-summary', 'export-summary', 'vector-limit']) {
    const element = pdf.getElementById(id);
    if (element) observer.observe(element, { childList: true, attributes: true, subtree: true });
  }
  pdf.addEventListener('change', () => link.update());
  link.update();
}, true);
