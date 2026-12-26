import {read,template,methods} from './operationSchemas';
import {layout,plan} from './diagram';
import {z} from 'zod/v4';
import type {Reply} from '../shared/bridge';
import {drawing,search,findIcons,draw,resolveLayer,type Icon,type Prepared} from './draw';
import {edit} from './editMethod';

export interface Layer {
  uid:string; name?:string; type:string; text?:string;
  locked?:boolean; visible:boolean; isEditing?:boolean; left:number; top:number;
  fill?:unknown; fontSize?:number;
  attachStart?:{id:string}; attachEnd?:{id:string};
  stroke?:string;strokeWidth?:number;route?:string;headEnd?:string;
  getAbsPoints():{x:number;y:number}[];
  meta?:{kind:string;file?:string};
  calcTransformMatrix():number[];
  getBoundingRect(absolute:true,calculate:true):{left:number;top:number;width:number;height:number};
  set(props:{stroke?:string;strokeWidth?:number;route?:string;headEnd?:string;text?:string;left?:number;top?:number;fill?:string;fontSize?:number}):void;
  setCoords():void;
}
export interface Sketch {
  lib:{search(keyword:string):Icon[];byFile:Map<string,Icon>};
  compileSketch(spec:unknown,existing?:Map<string,Layer>):Promise<Prepared>;
  replaceSketch(figure:Prepared):void;
  previewSketch(scale:number):string;
  starterTemplates:{id:string;name:string}[];
  loadTemplate(id:string):Promise<void>;
  title():string;
  cmd(id:string):void;
  renderProps():void;
  renderLayers():void;
  editor:EventTarget&{
    history:string[]; future:string[]; artboard:{width:number;height:number}; _muted:number;
    toJSON():unknown; loadJSON(data:unknown,options:{keepHistory:true}):Promise<void>;
    _emit(name:'history'):void; zoomToFit():void;
    updateAttachments():void;
    selected():Layer[]; flushHistory():void;
    canvas:{
      add(o:Layer):void;
      getObjects():Layer[];
      discardActiveObject():void;
      requestRenderAll():void;
      renderAll():void;
      fire(name:'object:modified',data:{target:Layer}):void;
    };
  };
}
export const host=window as unknown as {__ready?:boolean;app?:Sketch};

export function operations(){return methods;}
function describe(layer:Layer){
  // Fabric's matrix includes the parent transform while a multi-selection is active.
  const [,,,,x,y]=layer.calcTransformMatrix();
  return {id:layer.uid,type:layer.type,name:layer.name?.slice(0,128),x,y,
    ...(layer.meta?.kind==='icon'?{icon:layer.meta.file}:{}),
    ...(layer.type==='connector'?{from:layer.attachStart?.id,to:layer.attachEnd?.id,route:layer.route,head:layer.headEnd,
      stroke:layer.stroke,strokeWidth:layer.strokeWidth,points:layer.getAbsPoints().map(({x,y})=>[x,y])}:{}),
    locked:!!layer.locked,visible:layer.visible,text:layer.text?.slice(0,500),
    ...(typeof layer.fill==='string'?{fill:layer.fill}:{}),
    ...(typeof layer.fontSize==='number'?{fontSize:layer.fontSize}:{}),
    ...(layer.text&&layer.text.length>500?{truncated:true}:{})};
}
export function inspect(start=1,count=100){
  const app=host.app;
  if(!host.__ready||!app)return {ready:false};
  const all=app.editor.canvas.getObjects();
  const {width,height}=app.editor.artboard;
  return {ready:true,width,height,templates:app.starterTemplates,selected:app.editor.selected().map(o=>o.uid),total:all.length,start,
    layers:all.slice(start-1,start-1+count).map(describe)};
}
function parse<T>(schema:z.ZodType<T>,input:unknown){
  const result=schema.safeParse(input);
  if(!result.success)throw Error('请检查示意图参数及字段范围。'+result.error.issues[0].path.join('.'));
  return result.data;
}
function modify(app:Sketch,args:z.infer<typeof edit>){
  const {id,text,fill,fontSize,stroke,strokeWidth,route,head,dx,dy}=args;
  const {editor}=app,{canvas,artboard}=editor;
  const selected=editor.selected();
  const layer=resolveLayer(app,id);
  const before=describe(layer);
  if(dx!==undefined&&args.x!==undefined||dy!==undefined&&args.y!==undefined)throw Error('位移和绝对位置不能同时填写。');
  const x=dx===undefined?args.x:before.x+dx,y=dy===undefined?args.y:before.y+dy;
  if(layer.locked||!layer.visible)throw Error('该图层已锁定或隐藏。');
  if(Object.keys(args).length===1)throw Error('请指定要修改的属性。');
  const isText=['textbox','i-text','text'].includes(layer.type);
  if((text!==undefined||fontSize!==undefined)&&!isText)throw Error('该图层不是文字。');
  if(fill!==undefined&&!isText&&!['rect','ellipse','circle','polygon','triangle','path'].includes(layer.type))throw Error('这个图层不支持修改填充色。');
  if((route||head)&&layer.type!=='connector')throw Error('请选择连接线。');
  if((layer.attachStart||layer.attachEnd)&&(x!==undefined||y!==undefined))throw Error('请移动连接线所附着的图层。');
  if(x!==undefined&&(x<0||x>artboard.width)||y!==undefined&&(y<0||y>artboard.height))throw Error('中心坐标超出画板。');
  // Convert selection-relative coordinates back to the artboard before applying the edit.
  editor.flushHistory();
  if(selected.length>1)throw Error('请退出多选后再修改单个图层。');
  const label=layer.uid.startsWith('spec:')&&canvas.getObjects().find(o=>o.uid==='spec:label:'+layer.uid.slice(5));
  if(label&&(x!==undefined||y!==undefined)&&(label.locked||!label.visible))throw Error('关联标签已隐藏或锁定。');
  layer.set({...stroke?{stroke}:{},...strokeWidth?{strokeWidth}:{},...route?{route}:{},...head?{headEnd:head}:{},
    ...text===undefined?{}:{text},...fill===undefined?{}:{fill},...fontSize===undefined?{}:{fontSize}});
  const center=describe(layer);
  layer.set({left:layer.left+((x??before.x)-center.x),top:layer.top+((y??before.y)-center.y)});
  layer.setCoords();
  if(label&&(x!==undefined||y!==undefined)){
    label.set({left:label.left+((x??before.x)-before.x),top:label.top+((y??before.y)-before.y)});
    label.setCoords();
  }
  canvas.fire('object:modified',{target:layer});
  editor.flushHistory();
  canvas.requestRenderAll();
  app.renderProps();
  app.renderLayers();
  return describe(layer);
}

export async function invoke(name:string,args:Record<string,unknown>,shouldCancel?:()=>boolean):Promise<Reply>{
  if(shouldCancel?.())throw Error('已停止，画板未变。');
  const app=host.app;
  if(!host.__ready||!app||app.editor._muted)throw Error('请等待示意图加载完成。');
  if(name==='sketch_read'){
    const {start,count}=parse(read,args);
    const details=inspect(start,count);
    return {text:'画板共 '+details.total+' 个图层。',details};
  }
  if(name==='sketch_icons')return findIcons(app,parse(search,args));
  if(document.querySelector('#dialog[open]')||app.editor.selected().some(o=>o.isEditing))
    throw Error('请先关闭弹窗并结束文字编辑。');
  if(name==='sketch_draw'||name==='sketch_diagram'){
    const spec=name==='sketch_diagram'?layout(app,parse(plan,args)):parse(drawing,args);
    const {text,picture,outside}=await draw(app,spec,shouldCancel);
    return {text,picture,details:{...inspect(1,app.editor.canvas.getObjects().length),outside}};
  }
  if(name==='sketch_template'){
    const {id}=parse(template,args);
    const entry=app.starterTemplates.find(t=>t.id===id);
    if(!entry)throw Error('请使用 sketch_read 列出的内置模板 id。');
    await app.loadTemplate(id);
    const all=app.editor.canvas.getObjects();
    if(!all.length||app.title()!==entry.name||id==='cell'&&!all.some(o=>o.text==='Eukaryotic cell'))
      throw Error('未能加载示意图模板，请检查本机图标库。');
    return {text:'已打开 '+entry.name+'，共 '+all.length+' 个图层。',details:inspect()};
  }
  if(name==='sketch_edit'){
    const layer=modify(app,parse(edit,args));
    return {text:'已修改图层 '+layer.id+'，可撤销。',details:{layer},picture:app.previewSketch(.6)};
  }
  throw Error('示意图没有这个方法。');
}
