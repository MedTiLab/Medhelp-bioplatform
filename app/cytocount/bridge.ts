import {onlineDemo} from '../shared/edition.ts';
import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import { findHost, readColors } from '../shared/bridge';
import { connect } from '../shared/connect';
import type { Action } from '../shared/connect';

type CsvButton = HTMLButtonElement & { bpCsv: (kind: 'detections' | 'summary') => Promise<File | undefined> };
const button = () => document.querySelector<CsvButton>('#exportMenuBtn')!;
const text = (id: string) => document.getElementById(id)?.textContent?.trim() || '';
const running = () => !!document.querySelector('#analyzingOverlay:not(.hidden)');
const fl = () => document.documentElement.dataset.mode === 'fluorescence';
const field = (id:string) => document.getElementById(id) as HTMLInputElement;
const squares = () => [...document.querySelectorAll<HTMLButtonElement>('#squareMatrix .sq-cell')];
const layers = () => ['layerDetections','layerGrid',fl()?'layerNegative':'layerClumps','layerExcluded'].map(field);
const layerName = (input:HTMLInputElement) => input.parentElement!.textContent!.trim();
const colors = () => ({
  ...readColors(document.documentElement, { panel:'bg', elev:'surface', ink:'text', mute:'text-muted', edge:'border-strong',
    line:'border', 'hover-bg':'surface-hover', inverse:'primary-text', amber:'warn', error:'dead' }),
  'font-sans':getComputedStyle(document.body).fontFamily,
});
function read() {
  const busy = running();
  const available = !button().disabled && !busy;
  const mode = fl() ? '荧光' : '明场';
  const settings = { colors:colors(), busy, canUndo:!!document.querySelector('#undoBtn:enabled') };
  if (!available) return { ...settings, facts:[], subject: busy ? text('analyzingText') : mode + '计数',
    summary:[busy ? '请稍候。' : '可以打开图片，也可以说“试用明场示例”或“试用荧光示例”。'] };
  const alert = document.querySelector(fl() ? '#flWarnings .warning-box' : '#warningsList .warning-box');
  const estimated = !!document.querySelector('#concValue.is-estimated');
  const conc = text('concValue');
  const facts = fl() ? [{text:text('flTotalCaption'),note:text('flTotal')}] : [
    { text:text('liveLabel'), note:text('liveCount') }, { text:'死细胞', note:text('deadCount') }, { text:'存活率', note:text('viabValue') },
    { text:'图像检查', note:text('qcBadge'), warn:!document.querySelector('#qcBadge.pass') },
  ];
  facts.push({ text:'比例尺', note:text('scaleChip'), warn:estimated || conc === '--' });
  facts.push({text:'稀释倍数和计数室深度', note:text('dilutionHeroBadge')});
  if (conc !== '--') facts.push({text:'浓度区间', note:text('concCI')});
  if (fl()) {
    for (const channel of document.querySelectorAll('#flStrip > *')) {
      const [name,rate,count]=[...channel.children].map(el=>el.textContent?.trim());
      facts.push({text:name || '通道',note:rate+' ('+count+')'});
    }
    for (const combo of document.querySelectorAll('#flCombos .kv-row')) {
      facts.push({text:combo.firstElementChild!.textContent!,note:combo.lastElementChild!.textContent!});
    }
    for (const row of document.querySelectorAll<HTMLElement>('#thresholdList [data-key]')) {
      facts.push({text:row.dataset.key+' 阈值',note:row.querySelector('.threshold-head .mono')!.textContent!});
    }
  } else {
    facts.push({text:'视野设置',note:document.querySelector('#gridModeSelect option:checked')?.textContent || ''},
      {text:'检测直径设置',note:field('minDiamInput').value+'–'+field('maxDiamInput').value+' µm'},
      {text:'检测直径中位数',note:text('qcMedianDiam')});
    const grid=squares();
    if (grid.length>1) facts.push({text:'已计入格子',note:grid.flatMap((cell,i)=>cell.classList.contains('selected')?[i+1]:[]).join('、')});
  }
  facts.push({text:'显示图层',note:layers().filter(input=>input.checked).map(layerName).join('、') || '无'});
  const subject = document.querySelector<HTMLInputElement>('#sampleNameInput')!.value || '未命名样本';
  return { ...settings, subject, facts, summary:[
    conc === '--' ? '缺少比例尺，无法报告浓度。' : mode + '计数的' + (estimated ? '估计' : '') + '浓度为 ' + conc + ' cells/mL。',
    alert?.textContent?.trim() || '', onlineDemo?'可以导出汇总 CSV 或带有标记的图片。':'可以说“送到统计”发送汇总 CSV，或“发送细胞列表到统计”。',
  ].filter(Boolean) };
}

async function sendCsv(cells: boolean) {
  const host = findHost();
  if (!host) return '请在 BioPlatform 里打开计数。';
  if (button().disabled || running()) return '请先完成计数。';
  const name = cells ? '细胞列表' : '计数汇总';
  if (!confirm('将把' + name + ' CSV 送到“统计”。确认导入后，会换掉“统计”里打开的内容。继续吗？')) return '已取消发送。';
  try {
    const file = await button().bpCsv(cells ? 'detections' : 'summary');
    if (!file) return '计数未能导出 CSV。';
    return await host.give('sigcurve', [{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
  } catch (error) {
    return '没有确认“统计”收到数据。' + (error instanceof Error ? error.message : '');
  }
}
const actions = {
  '#fileInput':'打开图像', '#historyBtn':'历史', '#closeHistoryBtn':'关闭历史', '#loadDefaultDemoBtn':'试用明场示例',
  '#loadClumpDemoBtn':'试用细胞团', '#loadFluorDemoBtn':'试用荧光示例', '[data-tab=results]':'计数',
  '[data-tab=params]':'设置', '[data-tab=seeding]':'接种', '#reanalyzeBtn':'重新计数', '#zoomFitBtn':'适应窗口',
  '#zoomInBtn':'放大', '#zoomOutBtn':'缩小', '#redoBtn':'重做', '[data-mode-set=brightfield]':'明场',
  '[data-mode-set=fluorescence]':'荧光', '[data-theme-set=light]':'浅色', '[data-theme-set=dark]':'深色',
  '[data-export=pdf]':'导出 PDF','[data-export=summary]':'导出汇总 CSV','[data-export=detections]':'导出细胞列表 CSV',
  '[data-export=png]':'导出标注图 PNG',
};
function available(id:string) {
  const element=document.querySelector<HTMLButtonElement>(id);
  if (!element || element.disabled || running()) return false;
  if (id.startsWith('[data-export')) return !button().disabled;
  if (id==='#closeHistoryBtn') return !!element.getClientRects().length;
  return !id.startsWith('[data-theme-set');
}
function analysis():Action[] {
  if (button().disabled || running()) return [];
  const commands:Action[]=[];
  for (const chip of document.querySelectorAll<HTMLButtonElement>('[data-dilution]:enabled:not(.active)')) {
    const factor=chip.dataset.dilution;
    commands.push({id:'dilution-'+factor,label:'稀释倍数设为 '+factor+' 倍并重算浓度',run:()=>chip.click()});
  }
  const recount=field('reanalyzeBtn');
  if (!fl() && !recount.disabled) {
    for (const preset of document.querySelectorAll<HTMLButtonElement>('[data-preset]:enabled')) {
      commands.push({id:'count-'+preset.dataset.preset,label:'按'+preset.querySelector('strong')!.textContent+'预设重新计数',
        note:preset.querySelector('span')?.textContent || '',run(){preset.click();recount.click();}});
    }
  }
  if (fl()) {
    for (const row of document.querySelectorAll<HTMLElement>('#thresholdList [data-key]')) {
      const reset=row.querySelector<HTMLButtonElement>('button:enabled');
      if (reset) commands.push({id:'threshold-'+row.dataset.key,label:'恢复 '+row.dataset.key+' 自动阈值',run:()=>reset.click()});
    }
  } else {
    const grid=squares(), selected=grid.filter(cell=>cell.classList.contains('selected'));
    grid.forEach((cell,i)=>{
      if (!cell.hasAttribute('aria-pressed') || cell.disabled) return;
      const active=cell.getAttribute('aria-pressed')==='true';
      if (active && selected.length===1) return;
      commands.push({id:'square-'+(i+1)+(active?'-off':'-on'),label:(active?'排除':'计入')+'第 '+(i+1)+' 格并重算',run:()=>cell.click()});
    });
  }
  for (const input of layers()) {
    if (!input.disabled) commands.push({id:input.id+(input.checked?'-off':'-on'),
      label:(input.checked?'隐藏':'显示')+layerName(input)+'图层',run:()=>input.click()});
  }
  for (const id of ['splitClumpsToggle',...(fl()?[]:['gridSuppressToggle'])]) {
    const input=field(id);
    if (!input.disabled && !recount.disabled) commands.push({
      id:id+(input.checked?'-off':'-on'),label:(input.checked?'关闭':'启用')+input.parentElement!.textContent?.trim()+'并重新计数',
      run(){input.click();recount.click();},
    });
  }
  return commands;
}
connect({
  id:'cytocount', read,
  ...editor(()=>({
    mode:fl()?'fluorescence':'brightfield',dilution:field('dilutionInput')?.value,
    layers:layers().filter(Boolean).map(el=>({id:el.id,label:layerName(el),visible:el.checked})),
    counts:read().facts
  }),()=>button().disabled||running()?[]:[
    method(editorMethods.cytocount_dilution,({factor})=>{
      const input=field('dilutionInput');
      if(!input||input.disabled)throw Error('现在无法修改稀释倍数。');
      input.value=String(factor);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      return '稀释倍数 '+input.value+' · '+text('concValue')+' '+text('concUnit');
    }),
    method(editorMethods.cytocount_layer,({id,visible})=>{
      const layer=layers().find(item=>item.id===id&&!item.disabled);
      if(!layer)throw Error('当前图像没有此图层。');
      if(layer.checked!==visible)layer.click();
      return (layer.checked?'已显示':'已隐藏')+layerName(layer);
    })
  ]),

  setDark: dark => document.querySelector<HTMLElement>('[data-theme-set=' + (dark ? 'dark' : 'light') + ']')?.click(),
  undo: () => document.getElementById('undoBtn')?.click(),
  commands: () => [
    ...Object.entries(actions).map(([id,label]) => ({ id, label, agent:available(id), run() {
      const action = document.querySelector<HTMLElement>(id);
      if (!action || action.matches(':disabled')) return '暂时不能' + label + '。';
      if (id.startsWith('[data-export') && (running() || button().disabled)) return '请先完成计数。';
      action.click();
    } })),
    ...analysis(),
    { id:'send-summary', label:'送到统计', note:'汇总 CSV', agent:!button().disabled && !running(), run: () => sendCsv(false) },
    { id:'send-cells', label:'发送细胞列表到统计', agent:!button().disabled && !running(), run: () => sendCsv(true) },
  ],
  say: async text => /(?:送|传|发|导入|转到).*(?:统计|sigcurve)/i.test(text) ? { text:await sendCsv(/列表|明细|逐个/.test(text)) } : null,
});
