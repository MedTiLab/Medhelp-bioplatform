// The editor compiles its own declarative JSON format. Never accept serialized
// Fabric objects, source URLs or a path outside the packaged library index.
import {z} from 'zod/v4';
import type {Sketch,Layer} from './operations';

const color=z.string().regex(/^#[0-9a-fA-F]{6}$/);
const dimension=z.number().positive().max(12000);
const canvasSize=z.int().min(64).max(12000);
const coordinate=z.number().min(0).max(12000);
const label=z.string().min(1).max(1000);
const key=z.string().max(120).regex(/^[\w.-]+$/);
const object=z.strictObject({
  id:key,query:z.string().trim().min(1).max(120).optional().describe('按英文关键词在本机匹配并放置一个图标，不用填 icon'),icon:z.string().min(1).max(256).optional(),text:label.optional(),
  shape:z.enum(['rect','ellipse']).optional(),points:z.array(z.array(coordinate).length(2)).min(2).max(2000).optional(),
  x:coordinate.optional(),y:coordinate.optional(),width:dimension.optional(),height:dimension.optional(),
  size:dimension.optional(),label:label.optional(),fontSize:z.number().min(1).max(500).optional(),
  align:z.enum(['left','center','right','justify']).optional(),bold:z.boolean().optional(),italic:z.boolean().optional(),
  angle:z.number().min(-360).max(360).optional(),opacity:z.number().min(0).max(1).optional(),
  stroke:color.optional(),strokeWidth:z.number().min(0).max(200).optional(),fill:color.optional(),silhouette:color.optional(),
});
const connection=z.strictObject({
  from:label,to:label,head:z.enum(['none','arrow','open','bar','circle','square','diamond']).optional(),
  route:z.enum(['straight','elbow','down']).optional(),stroke:color.optional(),strokeWidth:z.number().min(.1).max(200).optional(),
});
export const drawing=z.strictObject({
  append:z.boolean().optional().describe('向当前图追加对象或连线时必须为 true。只拉线传 objects: [] 和 connections。'),
  title:label.optional(),width:canvasSize.optional(),height:canvasSize.optional(),
  background:z.union([color,z.literal('transparent')]).optional(),alt:label.optional(),
  layout:z.enum(['horizontal','vertical']).optional(),objects:z.array(object).max(400),
  connections:z.array(z.union([connection,label])).max(400).optional(),preview:z.boolean().optional(),
});
export const search=z.strictObject({query:z.string().trim().min(1).max(120),limit:z.int().min(1).max(40).optional()});
export interface Icon {
  name:string;file:string;source:string;author:string;category:string;license:string;imageOnly:boolean;
}
export interface Prepared {
  artboard:{width:number;height:number};objects:Layer[];title:string;
}
const terms=new Map(Object.entries({
  '肝':'liver','肝脏':'liver','肝癌':'liver hcc','肝硬化':'cirrhotic liver','肝纤维化':'fibrotic liver',
  '细胞':'cell','细胞核':'nucleus','线粒体':'mitochondrion','抗体':'antibody','小鼠':'mouse',
  '显微镜':'microscope','心脏':'heart','血管':'blood vessel','肿瘤':'tumor','神经元':'neuron',
}));
export function findIcons(app:Sketch,{query,limit=10}:z.infer<typeof search>){
  const keyword=terms.get(query)??query;
  if(!/[a-z0-9]/i.test(keyword))throw Error('请用英文关键词搜索图标。');
  const matches=app.lib.search(keyword);
  const icons=matches.slice(0,limit).map(({name,file,source,author,category,license,imageOnly})=>
    ({name,file,source,author,category,license,imageOnly}));
  return {text:'本机图标库匹配到 '+matches.length+' 个图标。',details:{keyword,icons,total:matches.length}};
}

export function resolveLayer(app:Sketch,ref:string){
  const all=app.editor.canvas.getObjects();
  const key=ref.replace(/^@name:/,'');
  let matches=ref==='@selected'?app.editor.selected():ref==='@connector'?all.filter(o=>o.type==='connector'):
    ref.startsWith('@text:')?all.filter(o=>o.text===ref.slice(6)):
    all.filter(o=>o.uid===key||o.uid==='spec:'+key);
  if(!matches.length&&ref.startsWith('@name:'))matches=all.filter(o=>o.name===key);
  if(!matches.length&&!ref.startsWith('@'))matches=all.filter(o=>o.name===ref||o.text===ref);
  if(matches.length!==1)throw Error('找不到唯一的图层 '+ref+'。请核对名称或选中它。');
  return matches[0];
}

export async function draw(app:Sketch,{preview=true,append=false,...spec}:z.infer<typeof drawing>,shouldCancel?:()=>boolean){
  if(!spec.objects.length&&!(append&&spec.connections?.length))throw Error('请给出图层，或在现有图上追加连线。');
  const {editor}=app;
  const existing=append?new Map<string,Layer>():undefined;
  if(existing){
    if(editor.selected().length>1)throw Error('请先退出多选。');
    const ids=new Set(spec.objects.map(o=>o.id));
    if(editor.canvas.getObjects().some(o=>ids.has(o.uid.replace(/^spec:(?:label:)?/,''))))throw Error('新图层和现有图层重名。');
    for(const link of spec.connections??[]){
      for(const ref of typeof link==='string'?link.split(/\s*->\s*/):[link.from,link.to]){
        if(ids.has(ref))continue;
        let node=resolveLayer(app,ref);
        if(node.uid.startsWith('spec:label:'))node=resolveLayer(app,node.uid.slice(11));
        if(node.type==='connector'||node.locked||!node.visible)throw Error('连线需要两个可见、未锁定的图形。');
        existing.set(ref,node);
      }
    }
    spec.width=editor.artboard.width;
    spec.height=editor.artboard.height;
  }
  for(const obj of spec.objects){
    if(obj.query){
      if(obj.icon)throw Error('请只给图标编号或关键词。');
      const [hit]=app.lib.search(terms.get(obj.query)??obj.query);
      if(!hit)throw Error('图标库中未找到 '+obj.query+'。');
      obj.icon=hit.file;
      delete obj.query;
    }
    if(obj.icon!==undefined&&!app.lib.byFile.has(obj.icon))
      throw Error('请先用 sketch_icons 搜索，再使用返回的本机图标 file 值。');
  }
  // The native compiler may await local SVGs. Don't replace a drawing the user
  // changed while those resources were loading.
  let changed=false;
  const mark=()=>{changed=true;};
  editor.addEventListener('changed',mark);
  let prepared:Prepared;
  try{prepared=await app.compileSketch(spec,existing);}
  finally{editor.removeEventListener('changed',mark);}
  // A background tab is valid. Leaving this tool, changing access or stopping a
  // request revokes the pending write even if its last local SVG just arrived.
  if(shouldCancel?.())throw Error('已停止，画板未变。');
  if(changed||editor._muted||document.querySelector('#dialog[open]')||editor.selected().some(o=>o.isEditing))
    throw Error('画板正在编辑，请重新读取。');
  editor.flushHistory();
  const previous=editor.toJSON(),history=editor.history.slice(),future=editor.future.slice();
  try{
    const before=append?editor.canvas.getObjects().length:0;
    if(append){
      for(const layer of prepared.objects){
        editor.canvas.add(layer);
        layer.setCoords();
      }
      editor.updateAttachments();
      editor.flushHistory();
      app.renderLayers();
      app.renderProps();
    }else app.replaceSketch(prepared);
    if(editor.canvas.getObjects().length!==before+prepared.objects.length)throw Error('图层未全部载入。');
    editor.canvas.renderAll();
  }catch(error){
    await editor.loadJSON(previous,{keepHistory:true});
    editor.history=history;
    editor.future=future;
    editor._emit('history');
    editor.zoomToFit();
    app.renderProps();
    app.renderLayers();
    throw error;
  }
  const {width,height}=prepared.artboard;
  const outside=editor.canvas.getObjects().filter(o=>{
    const b=o.getBoundingRect(true,true);
    return b.left<-.5||b.top<-.5||b.left+b.width>width+.5||b.top+b.height>height+.5;
  }).map(o=>o.uid);
  let picture:string|undefined;
  if(preview){
    try{picture=app.previewSketch(Math.min(1,1600/Math.max(width,height)));}
    catch{ /* The native drawing is still editable if image export is unavailable. */ }
  }
  const text=(append?'已追加 ':'已绘制“'+prepared.title+'”，共 ')+prepared.objects.length+' 个可编辑图层，可撤销。'+
    (outside.length?'超出画板的图层有 '+outside.join('、')+'。':'')+
    (preview&&!picture?'预览生成失败，请在画板查看。':'');
  return {text,picture,outside};
}
