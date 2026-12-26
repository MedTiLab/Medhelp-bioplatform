import {native} from '../shared/native';
import type {Action} from '../shared/connect';
import type {Fact} from '../shared/bridge';
import {host,inspect,invoke,operations} from './operations';
const controls:[string,string,string?][]=[
  ['打开文件','[data-cmd=open]'],['导入图片','[data-cmd=import]'],['保存项目','[data-cmd=save]'],
  ['导出','[data-cmd=export]'],['重做','[data-cmd=redo]'],['查看署名','[data-tab=credits]'],
  ['模板','[data-tab=templates]','示例 样例'],['图标库','[data-tab=icons]'],['形状','[data-tab=shapes]'],
  ['线条','[data-tab=lines]'],['文字','[data-tab=text]'],['查看上传的图片','[data-tab=uploads]'],
  ['适应窗口','[data-cmd=zoomFit]'],['实际大小','[data-cmd=zoom100]'],['放大','[data-cmd=zoomIn]'],
  ['缩小','[data-cmd=zoomOut]'],['打开命令面板','[data-cmd=commands]'],['投稿检查','[data-cmd=preflight]'],
  ['查看快捷键','[data-cmd=shortcuts]'],['全局样式','[data-cmd=styles]'],['查看版本','[data-cmd=versions]'],
];
const csvTypes:Record<string,string>={plate:'孔板热图',pathway:'通路数值图',timeline:'时间轴',icons:'按数值缩放图标',counts:'队列象形图',intervals:'基因组区间图'};
const dialog=()=>document.querySelector<HTMLDialogElement>('#dialog[open]');
const csv=()=>dialog()?.querySelector<HTMLInputElement>('input[accept=".csv,text/csv"]');
const source=()=>dialog()?.querySelector<HTMLTextAreaElement>('textarea.code');
// The layer panel renders later than the underlying Fabric edit.
const layers=()=>host.app?.editor?.canvas?.getObjects() ?? [];
const selected=()=>host.app?.editor?.selected() ?? [];
const text=(selector:string)=>document.querySelector(selector)?.textContent?.trim();
let revision=0,lastSelection='',lastImage='',lastInput='';

function read() {
  const editor=host.app?.editor, selection=selected().map(el=>el.uid).join(',');
  const current=editor?.history?.at(-1) || '', input=csv()?source()?.value || '':'';
  // Distinguish edits or selection changes even if the layer count stays the same.
  if (selection!==lastSelection || current!==lastImage || input!==lastInput) {
    lastSelection=selection;lastImage=current;lastInput=input;revision++;
  }
  const facts:Fact[]=[
    {text:'图层',note:String(layers().length)},{text:'已选图层',note:String(selected().length)},
    {text:'当前面板',note:text('[data-tab].active')},{text:'缩放',note:text('#zoomLabel')},
  ];
  const summary=['导出前请在“署名”中核对每个图标的许可。'];
  if (editor) facts.push({text:'画板',note:editor.artboard.width+' × '+editor.artboard.height+' px'});
  if (selected().length) facts.push({text:'选中内容',note:selected().slice(0,4).map(el=>el.name || el.text?.slice(0,30) || el.type).join('、')});
  if (csv()) {
    const mode=dialog()!.querySelector('select')!.value;
    facts.push({text:'插图类型',note:csvTypes[mode]},{text:'CSV 来源',note:csv()?.files?.[0]?.name || '编辑框内容'},
      {text:'所需列',note:text('#dialogBody .explain')?.split('·').at(-1)?.trim()});
    summary.push('根据当前 CSV 重新绘制会替换画板，可以撤销。');
  } else if (dialog()?.querySelector('[aria-label="Print preset"]')) {
    facts.push({text:'投稿检查',note:text('#dialogBody strong[role=status]'),warn:!!dialog()?.querySelector('.record')});
    summary.push(...[...document.querySelectorAll('#dialogBody .record > span')].slice(0,3).map(el=>el.textContent || ''));
  }
  const error=text('#dialog[open] .error');
  if (error) summary.unshift(error);
  return {
    subject:document.querySelector<HTMLInputElement>('#docTitle')?.value || 'BioSketcher',
    canUndo:!dialog() && !!document.querySelector('[data-cmd=undo]:enabled'),revision,facts,summary,
    busy:!!(csv() && source()?.disabled || dialog()?.querySelector('.actions .primary:disabled')),
  };
}

function commands():Action[] {
  const dlg=dialog(),file=csv();
  if (dlg) {
    const list:Action[]=[{id:'close-dialog',label:'关闭当前弹窗',run:()=>dlg.close()}];
    if (file && !source()?.disabled) {
      const mode=dlg.querySelector('select')!, build=dlg.querySelector<HTMLButtonElement>('.actions .primary')!;
      list.push({id:'load-csv',label:'选择本地 CSV 文件',run:()=>file.click()});
      for (const option of mode.options) if (!option.selected) {
        list.push({id:'csv-'+option.value,label:'插图类型设为'+csvTypes[option.value],run(){
          mode.value=option.value;mode.dispatchEvent(new Event('change',{bubbles:true}));
        }});
      }
      if (source()?.value.trim() && !build.disabled) list.push({
        id:'build-csv',label:'根据 CSV 生成插图',note:csvTypes[mode.value]+'，替换画板，可撤销',run:()=>build.click(),
      });
    }
    return list;
  }
  const list:Action[]=controls.map(([label,selector,keywords],i)=>{
    const target=document.querySelector<HTMLElement>(selector);
    return {id:String(i),label,keywords,agent:target?.matches(':disabled,[aria-disabled=true]')===false,run(){
      if (!target || target.matches(':disabled,[aria-disabled=true]')) return '当前页面无法使用“'+label+'”。';
      target.click();
    }};
  });
  const command=(id:string,label:string):Action=>({id,label,run:()=>host.app!.cmd(id)});
  if (!host.app?.cmd) return list;
  list.push(command('csv','从 CSV 创建插图'));
  list.push({id:'example-cell',label:'打开细胞结构样例',note:layers().length?'替换当前画板，可撤销':'加载可编辑的细胞结构图',
    async run(){
      // The app object exists before the icon library and autosave have loaded.
      const until=Date.now()+10000;
      while(!host.__ready&&Date.now()<until)await new Promise(done=>setTimeout(done,50));
      if(!host.__ready||!host.app?.loadTemplate||dialog())throw Error('示意图还没准备好，请等待图标库加载并关闭弹窗。');
      await invoke('sketch_template',{id:'cell'});
      return '已打开细胞结构样例，共 '+layers().length+' 个图层，可以直接编辑。';
    }});
  if (!layers().length) return list;
  list.push(command('selectAll','全选可编辑图层'));
  if (selected().length) list.push(command('duplicate','复制选中图层并创建副本'));
  if (selected().length>1) list.push(command('group','组合选中图层'));
  if (selected().length===1 && selected()[0].type==='group') list.push(command('ungroup','取消图层组合'));
  for (const format of ['SVG','PNG','PDF']) {
    list.push({id:'export-'+format.toLowerCase(),label:'导出 '+format,note:'整张画板，使用原生导出默认值，请先核对署名',run(){
      host.app!.cmd('export');
      const choice=[...document.querySelectorAll<HTMLButtonElement>('#dialog[open] .preset-grid button')].find(b=>b.textContent===format);
      const save=document.querySelector<HTMLButtonElement>('#dialog[open] .actions .primary');
      if (!choice || !save) return '请在左侧选择导出格式。';
      choice.click();save.click();
    }});
  }
  return list;
}

const link=native('biosketcher',{read,commands,inspect,operations,invoke,undo(){host.app?.cmd('undo');}});
document.getElementById('dialog')?.addEventListener('close',link.update);
document.addEventListener('input',()=>link.update());
