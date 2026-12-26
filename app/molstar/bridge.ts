import {editor,method} from '../shared/editor';
import {editorMethods} from '../shared/editorMethods';
import {native} from '../shared/native';
import {findHost} from '../shared/bridge';
type Unit={id:number;kind:number;elements:Int32Array;model:{atomicHierarchy:{atoms:{label_atom_id:{value(i:number):string}}}}};
type Data={elementCount:number;models:{label:string}[];units:Unit[];unitMap:Map<number,Unit>};
type Structure={cell:{obj?:{label:string;data:Data}};components:{representations:{cell:{obj?:{label:string}}}[]}[]};
type Point={unit:Unit;indices:Int32Array};
type Loci={kind:'element-loci';structure:Data;elements:Point[]};
type EventSource={subscribe(notify:()=>void):unknown};
type Measurement={obj?:{data:{repr:{getAllLoci():{shape?:{name:string}}[]}}}};
type Plugin={
  managers:{structure:{
    hierarchy:{current:{structures:Structure[]};selection:{structures:Structure[]};behaviors:{selection:EventSource}};
    selection:{stats:{elementCount:number};getStructure(data:Data):Data|undefined;events:{changed:EventSource};
      fromLoci(modifier:'set',loci:Loci,granularity:boolean):void};
    measurement:{state:{distances:Measurement[];angles:Measurement[]};behaviors:{state:EventSource};
      addDistance(a:Loci,b:Loci):Promise<unknown>;addAngle(a:Loci,b:Loci,c:Loci):Promise<unknown>};
    component:{applyPreset(structures:Structure[],provider:unknown):Promise<void>};
  };camera:{reset():void};interactivity:{lociSelects:{deselectAll():void}}};
  isBusy:boolean;
  builders:{structure:{representation:{resolveProvider(name:string):unknown}}};
  behaviors:{layout:{leftPanelTabName:{next(name:string):void}};state:{isBusy:EventSource}};
  helpers:{viewportScreenshot:{mimeType:string;download():Promise<void>;getImageDataUri():Promise<string>}};
};
const plugin=()=> (window as unknown as {bpViewer?:{plugin:Plugin}}).bpViewer?.plugin;
const panels = [
  ['help','帮助'],['settings','设置'],['tree','状态树'],['state','插件状态'],
  ['controls','显示或隐藏控制面板'],['lighting','光照'],['snapshot','截图与状态快照'],
];
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
const filePanel=()=>[...document.querySelectorAll<HTMLButtonElement>('.msp-transform-header button')]
  .find(b=>b.textContent?.trim()==='打开文件')?.parentElement?.parentElement;
function pendingFile() {
  const panel=filePanel(), picker=panel?.querySelector<HTMLInputElement>('input[type=file]');
  const name=picker?.parentElement?.textContent?.trim();
  const apply=panel?.querySelector<HTMLButtonElement>('button.msp-btn-commit:enabled');
  if(picker?.files?.length && name && name!=='选择文件…' && apply)return {name,apply};
}
const openFile=async()=>{
  plugin()?.behaviors.layout.leftPanelTabName.next('root');
  await frame();
  const header=[...document.querySelectorAll<HTMLButtonElement>('.msp-transform-header button')].find(b=>b.textContent?.trim()==='打开文件');
  if(!header)return '请展开左侧的首页面板。';
  const input=()=>header.parentElement?.parentElement?.querySelector<HTMLInputElement>('input[type=file]');
  if(!input()){
    header.click();
    await frame();
  }
  const picker=input();
  if(!picker)return '请在左侧的“打开文件”中选择本机文件。';
  picker.click();
  return '选择本机文件后，在左侧确认格式并点击“应用”。';
};
function firstAtoms(data:Data,count:number):Loci|undefined {
  const unit=data.units.find(u=>u.kind===0 && u.elements.length>=count);
  if(unit)return {kind:'element-loci',structure:data,elements:[{unit,indices:Int32Array.from({length:count},(_,i)=>i)}]};
}
// The selection contains model element IDs. A measurement needs positions in
// each original unit, even if the user picked non-adjacent atoms.
function selectedAtoms(p:Plugin) {
  const {hierarchy,selection}=p.managers.structure;
  const count=selection.stats.elementCount;
  const loci:Loci[]=[];
  if(count===2 || count===3)for(const s of hierarchy.current.structures) {
    const structure=s.cell.obj?.data;
    if(!structure)continue;
    for(const selected of selection.getStructure(structure)?.units??[]) {
      const unit=structure.unitMap.get(selected.id);
      if(!unit || unit.kind!==0)return [];
      for(const id of selected.elements) {
        const index=unit.elements.indexOf(id);
        if(index<0)return [];
        loci.push({kind:'element-loci',structure,elements:[{unit,indices:new Int32Array([index])}]});
      }
    }
  }
  return loci.length===count?loci:[];
}
function atomOrder(atoms:Loci[]) {
  return atoms.map(({elements:[{unit,indices}]})=>unit.model.atomicHierarchy.atoms.label_atom_id.value(unit.elements[indices[0]])).join(' → ');
}
// Use Mol*'s own rendered measurement labels (including units and precision).
const label=(m:Measurement)=>m.obj?.data.repr.getAllLoci()[0]?.shape?.name;
async function measure(p:Plugin,count:number,atoms=selectedAtoms(p)) {
  if(atoms.length!==count)return '选区已经变化。请重新选择原子。';
  const measurement=p.managers.structure.measurement;
  const [a,b,c]=atoms;
  const added=count===2?await measurement.addDistance(a,b):await measurement.addAngle(a,b,c);
  if(!added)return '未能添加测量。';
  await frame();
  const group=count===2?measurement.state.distances:measurement.state.angles;
  return atomOrder(atoms)+' · '+(group.length && label(group[group.length-1]) || '已添加测量。');
}
const screenshot=async(send:boolean)=>{
  const p=plugin();
  if(!p?.managers.structure.hierarchy.current.structures.length)return '请先载入结构。';
  const helper=p.helpers.viewportScreenshot;
  if(helper.mimeType!=='image/png')return '请在截图设置中将格式切换为 PNG。';
  if(!send){await helper.download();return '已导出 PNG。';}
  const host=findHost();
  if(!host)return '请在平台内打开结构查看器。';
  if(!confirm('将当前视图的 PNG 放到组图画板。如果在组图首页，会新建画板。继续吗？'))return '已取消。';
  const url=await helper.getImageDataUri();
  if(!url.startsWith('data:image/png;'))return '截图格式已变化，请重新选择 PNG。';
  const bytes=new Uint8Array(await (await fetch(url)).arrayBuffer());
  return host.give('figsmith',[{name:'structure.png',bytes}]);
};
let watched:Plugin|undefined, revision=0;
const link=native('molstar',{
  ...editor(()=>{
    const m=plugin()?.managers.structure;
    const data=m?.hierarchy.selection.structures[0]?.cell.obj?.data;
    return {selected:m?.selection.stats.elementCount,
      units:data?.units.filter(u=>u.kind===0).slice(0,25).map(u=>({id:u.id,count:u.elements.length,
        atoms:Array.from(u.elements.slice(0,12),(index,i)=>({position:i+1,name:u.model.atomicHierarchy.atoms.label_atom_id.value(index)}))})),
      distances:m?.measurement.state.distances.slice(-5).map(label),angles:m?.measurement.state.angles.slice(-5).map(label)};
  },()=>{
    const p=plugin(),structures=p?.managers.structure.hierarchy.selection.structures;
    const data=structures?.length===1?structures[0].cell.obj?.data:undefined;
    if(!p||!data)return [];
    return [method(editorMethods.molstar_atoms,
      async({unit:id,positions,measure:calculate})=>{
        const atomic=data.units.filter(u=>u.kind===0);
        if(id===undefined&&atomic.length!==1)throw Error('当前结构有多个单元，请指定单元编号。');
        const unit=id===undefined?atomic[0]:data.unitMap.get(id);
        if(!unit||unit.kind!==0||positions.some(i=>i>unit.elements.length)||new Set(positions).size!==positions.length)
          throw Error('请核对当前单元和原子位置。');
        const loci=(indices:number[]):Loci=>({kind:'element-loci',structure:data,elements:[{unit,indices:Int32Array.from(indices,i=>i-1)}]});
        if(!calculate){
          p.managers.structure.selection.fromLoci('set',loci([...positions].sort((a,b)=>a-b)),false);
          return '已选 '+p.managers.structure.selection.stats.elementCount+' 个原子。';
        }
        if(![2,3].includes(positions.length))throw Error('测量需要两个或三个原子。');
        return measure(p,positions.length,positions.map(i=>loci([i])));
      })];
  }),

  anchor:'.msp-left-panel-controls-buttons',
  read(){
    const p=plugin(), managers=p?.managers.structure;
    if(p && watched!==p){
      watched=p;
      const {selection,hierarchy,measurement}=p.managers.structure;
      for(const source of [selection.events.changed,hierarchy.behaviors.selection,measurement.behaviors.state,p.behaviors.state.isBusy])
        source.subscribe(()=>{revision++;link.update();});
    }
    const objects=managers?.hierarchy.current.structures ?? [];
    const first=objects[0]?.cell.obj;
    const count=objects.reduce((n,o)=>n+(o.cell.obj?.data.elementCount??0),0);
    const summary:string[]=[];
    if(p && managers && objects.length) {
      const {selection,measurement,hierarchy}=managers, atoms=selectedAtoms(p);
      const styles=hierarchy.selection.structures.flatMap(s=>s.components.flatMap(c=>c.representations.map(r=>r.cell.obj?.label))).filter(Boolean);
      if(styles.length)summary.push('当前表示 · '+[...new Set(styles)].slice(0,6).join('、'));
      summary.push('已选 '+selection.stats.elementCount+' 个元素'+(atoms.length?' · '+atomOrder(atoms):''));
      const {distances,angles}=measurement.state;
      for(const [name,group] of [['距离',distances],['夹角',angles]] as const) {
        if(group.length)summary.push(name+' '+group.length+' 项 · '+group.slice(-3).map(label).filter(Boolean).join('、'));
      }
    }else summary.push('从本机打开结构文件，或将文件拖入视图。');
    const pending=pendingFile();
    if(pending)summary.push('待应用文件 · '+pending.name+'，请先确认格式。');
    return {dark:false,subject:first?.data.models[0]?.label || first?.label || 'Mol*',revision,busy:p?.isBusy??false,
      facts:[{text:'已载入结构',note:String(objects.length)},{text:'结构元素',note:String(count)}],
      colors:{panel:'#eeece7',elev:'#f8f7f5',ink:'#302820',text:'#463c31',mute:'#675d51',accent:'#945217',line:'#dfdbd3',edge:'#ccc5b8','hover-bg':'#e6e1d8'},
      summary};
  },
  commands() {
    const p=plugin(), current=p?.managers.structure.hierarchy.selection.structures??[];
    const loaded=!!p?.managers.structure.hierarchy.current.structures.length;
    const data=current.length===1?current[0].cell.obj?.data:undefined;
    const atoms=p?selectedAtoms(p):[], pending=pendingFile();
    return [
      {id:'open',label:'打开文件',keywords:'导入 载入结构 打开结构',run:openFile},
      ...(pending?[{id:'apply-file',label:'应用所选结构文件',note:pending.name,run:()=>pending.apply.click()}]:[]),
      ...(p && data ? [2,3].flatMap(n=>{
        const loci=firstAtoms(data,n);
        return loci?[{id:'select-'+n,label:'选择同一单元的前 '+n+' 个原子',run:()=>p.managers.structure.selection.fromLoci('set',loci,false)}]:[];
      }):[]),
      ...(p && atoms.length?[{id:atoms.length===2?'measure-distance':'measure-angle',
        label:atoms.length===2?'测量所选两原子的距离':'测量所选三原子的夹角',note:atomOrder(atoms),
        run:()=>measure(p,atoms.length)}]:[]),
      ...(p && p.managers.structure.selection.stats.elementCount?[{id:'deselect',label:'取消原子选择',run:()=>p.managers.interactivity.lociSelects.deselectAll()}]:[]),
      ...(p && current.length?[{id:'atomic-detail',label:'应用原子细节预设',note:'会替换当前结构的显示样式。',async run(){
        const preset=p.builders.structure.representation.resolveProvider('atomic-detail');
        if(!preset)return '当前没有原子细节预设。';
        await p.managers.structure.component.applyPreset(current,preset);
        await frame();await frame();
      }}]:[]),
      {id:'reset',label:'重置视角',keywords:'居中 重置缩放',agent:loaded,run:()=>{plugin()?.managers.camera.reset();}},
      {id:'png',label:'导出 PNG',keywords:'截图 下载 PNG',agent:loaded,run:()=>screenshot(false)},
      {id:'send',label:'送到组图',keywords:'发送到组图 发到组图',agent:loaded,run:()=>screenshot(true)},
      ...panels.flatMap(([id,label])=>{
        const button=document.querySelector<HTMLButtonElement>(
          '.msp-left-panel-controls-buttons button[title="'+label+'"],.msp-viewport-controls button[title="'+label+'"]');
        return button && !button.disabled ? [{id,label,run:()=>button.click()}] : [];
      }),
    ];
  },
});
