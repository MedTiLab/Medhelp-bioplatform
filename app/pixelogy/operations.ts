// Values come from the active Pixelogy session and its own measurement code.
// Indices exposed to the assistant start at one. Pixel coordinates start at zero.
import {z} from 'zod/v4';
import {channel,contrast,definitions,drawing,output,quantify,region,remove,select,stack,wand,zoom} from './operationSchemas';
import {effectivePixelSize,modes,project,stats,visibleSamples,type Roi,type Stage} from '@pixelogy/web/lib/model';
import {magicWandRegion,measure} from '@pixelogy/web/lib/measure';
import {contrastWindow} from '@pixelogy/web/lib/scientific';
import type {Session} from '@pixelogy/web/studio';
import type {Reply,ToolOperation} from '../shared/bridge';

type Current=()=>{v?:Session;busy:boolean};
type Camera=Session['camera'] & {
  bpTarget?:()=>{zoom:number;panX:number;panY:number};
  bpZoom?:(zoom:number)=>void;
};
function available(v:Session,name:string){
  if (name==='image_stack') return v.d.planes.length>1 || (v.d.timepoints?.length??1)>1;
  if (name==='image_select_roi'||name==='image_remove_roi') return v.s.rois.length>0;
  return true;
}

function parse<T extends z.ZodType>(schema:T,args:unknown):z.output<T>{
  const result=schema.safeParse(args);
  if(!result.success){
    const field=result.error.issues[0].path.join('.');
    throw Error((field?field+' ':'')+'参数无效，请核对字段、类型和范围。');
  }
  return result.data;
}

function inspect(v:Session,documentId:number){
  const {d,s,selected,wasmSnap:snap}=v;
  const roi=s.rois[selected];
  const summary=(r:Roi,i:number)=>({
    roi:i+1,kind:r.kind,name:r.name,x:r.x,y:r.y,width:r.w,height:r.h,visible:!r.hidden,background:!!r.background,
    color:r.color,points:r.points?.length,
  });
  const lanes=snap?.blot?.lanes;
  // Keep overview payloads bounded. Do not serialize image buffers, outlines,
  // segmentation masks, histograms or references into live session state.
  return {
    documentId,name:d.name,mode:d.mode,assay:s.subMode,tool:v.tool,tab:v.tab,panel:v.u.panel,
    width:d.width,height:d.height,dtype:d.sourceDtype,detector:Number.isFinite(d.ceiling)?d.ceiling:null,
    pixelSizeUm:effectivePixelSize(d,s),preprocessing:v.preprocessLabel,computedBy:snap?.computedBy,
    camera:(v.camera as Camera).bpTarget?.(),split:v.split,orthogonal:v.ortho,
    layer:s.z+1,layerCount:d.planes.length,frame:s.t+1,frameCount:d.timepoints?.length??1,
    projection:s.projection,showSaturation:s.hilo,saturatedPixels:snap?.saturation?.saturated_pixel_count,
    channel:v.ch+1,channels:d.names.map((name,i)=>({channel:i+1,name,...s.channels[i]})),
    roiCount:s.rois.length,rois:s.rois.slice(0,128).map(summary),
    selectedRoi:roi?{...summary(roi,selected),measurement:measure(d.planes[s.z][v.ch],d.width,roi)}:null,
    quantification:v.u.quant,scope:!!v.scope,
    laneCount:lanes?.length,lanes:lanes?.slice(0,80).map((l,i)=>({
      lane:i+1,bands:l.peaks.length,area:snap?.integratedAreas?.[i]??l.total_integrated_area,
      reference:s.reference===i,excluded:s.excluded.includes(i),
    })),
  };
}

function channelIndex(v:Session,number?:number){
  const i=number===undefined?v.ch:number-1;
  if(!v.d.planes[v.s.z]?.[i]||!v.s.channels[i])throw Error('该通道不存在。');
  return i;
}
function roiIndex(v:Session,number?:number){
  const i=number===undefined?v.selected:number-1;
  if(!v.s.rois[i])throw Error('找不到选区，请先创建或选择一个选区。');
  return i;
}

function measurement(v:Session,r?:Roi){
  const {d,s,ch}=v;
  const m=measure(d.planes[s.z][ch],d.width,r??{kind:'Rectangle',x:0,y:0,w:d.width,h:d.height});
  const area=r?(r.name||'选区 '+(v.selected+1)):'整层';
  return d.names[ch]+' · 第 '+(s.z+1)+' 层 · '+area+'。'+(m.n
    ?m.n+' 个像素，均值 '+m.mean+'，最小值 '+m.low+'，最大值 '+m.peak+'，总和 '+m.sum
      +(Number.isFinite(m.sd)?'，标准差 '+m.sd:'')+'。'
    :'没有可测量的像素。');
}

function adjust(v:Session,p:z.infer<typeof contrast>){
  const {s,d}=v, i=channelIndex(v,p.channel);
  const {preset,min,max,gamma,lut}=p;
  if(preset&&(min!==undefined||max!==undefined))throw Error('预设与手填上下限不能同时使用。');
  if(!preset&&min===undefined&&max===undefined&&gamma===undefined&&!lut)throw Error('请指定一项显示参数。');
  const a=d.planes[s.z][i],f32=a instanceof Float32Array;
  const {low,high}=stats(a,d.ceiling);
  const lower=f32?Math.min(low,0):0,upper=f32?Math.max(high,lower+1):d.ceiling;
  const step=f32?(upper-lower)/1000:1;
  const c={...s.channels[i]};
  if(preset==='auto'){
    const bounds=contrastWindow(visibleSamples(a,d.pngDisplayAlpha),d.ceiling);
    if(bounds.min===undefined||bounds.max===undefined)throw Error('没有可用于自动调整的像素。');
    Object.assign(c,bounds);
  }else if(preset==='full'){
    c.min=low;c.max=Math.max(high,low+step);
  }else if(preset==='reset'){
    c.min=lower;c.max=upper;c.gamma=1;
  }else if(min!==undefined||max!==undefined){
    c.min=min??c.min;c.max=max??c.max;
    if(c.min<lower||c.max>upper||c.min+step>c.max||(!f32&&(!Number.isInteger(c.min)||!Number.isInteger(c.max))))
      throw Error('显示上下限需要满足 '+lower+' ≤ min < max ≤ '+upper+'，最小间隔为 '+step+'。');
  }
  if(gamma!==undefined)c.gamma=gamma;
  if(lut)c.lut=lut;
  return {i,channels:s.channels.with(i,c)};
}

function createRegion(v:Session,args:Record<string,unknown>,useWand:boolean):Roi {
  const {d,s}=v;
  if(useWand){
    const {x,y,tolerance=s.wandTolerance,name}=parse(wand,args);
    if(x>=d.width||y>=d.height)throw Error('起点超出图像范围。');
    const plane=project(d,s.z,s.projection)[v.ch];
    const r=magicWandRegion(plane,d.width,d.height,x,y,tolerance);
    if(!r)throw Error('魔棒未找到连通选区。');
    return name?{...r,name}:r;
  }
  const {x,y,width:w,height:h,kind,name}=parse(region,args);
  if(kind==='Line'){
    if((!w&&!h)||x>=d.width||y>=d.height||x+w<0||y+h<0||x+w>=d.width||y+h>=d.height)
      throw Error('直线两端须在图像内，且不能重合。');
  }else if(w<=0||h<=0||x+w>d.width||y+h>d.height)throw Error('选区须在图像内，宽高必须是正整数。');
  return {x,y,w,h,kind,...(name?{name}:{})};
}

export function imageOperations(current:Current,idOf:(v:Session)=>number,run:(id:string)=>Promise<Reply>){
  return {
    operations(){
      const v=current().v;
      return v?definitions.filter(item=>available(v,item.name)):[];
    },
    inspect(){
      const {v,busy}=current();
      return {busy,loaded:!!v,...(v?inspect(v,idOf(v)):{})};
    },
    async invoke(name:string,args:Record<string,unknown>):Promise<Reply>{
      const {v,busy}=current();
      if(!v)throw Error('请先打开一张图像。');
      if(busy||window.frameElement?.hasAttribute('inert'))throw Error('图像尚未就绪或页面已切换。');
      if(!available(v,name))throw Error('当前图像不支持这项操作。');
      const {s,d}=v;
      // Wait for React and native analysis to publish the requested state.
      async function applied(test:(fresh:Session)=>boolean){
        const deadline=performance.now()+20000;
        do{
          await new Promise(resolve=>setTimeout(resolve,25));
          const fresh=current();
          if(!fresh.v||fresh.v.source!==v!.source||window.frameElement?.hasAttribute('inert'))throw Error('图像已切换，请重新读取页面。');
          if(!fresh.busy&&test(fresh.v))return fresh.v;
        }while(performance.now()<deadline);
        throw Error('未能核实操作结果，请检查图像工作区。');
      }
      const camera=v.camera as Camera;
      switch(name){
        case 'image_channel':{
          const p=parse(channel,args),i=channelIndex(v,p.channel);
          const channels=p.display?s.channels.map((c,j)=>({...c,visible:p.display==='all'||(p.display==='solo'?i===j:i===j?p.display==='show':c.visible)})):s.channels;
          if(p.display)v.change({channels});
          v.setCh(i);v.setTab('Display');
          const next=await applied(a=>a.ch===i&&a.s.channels===channels);
          return {text:'测量通道为 '+d.names[next.ch]+'。当前显示 '+(d.names.filter((_,j)=>next.s.channels[j].visible).join('、')||'无')+'。'};
        }
        case 'image_contrast':{
          const {i,channels}=adjust(v,parse(contrast,args));
          v.change({channels});v.setCh(i);v.setTab('Display');
          const next=await applied(a=>a.ch===i&&a.s.channels===channels);
          const c=next.s.channels[i];
          return {text:d.names[i]+' 的显示范围为 '+c.min+' 到 '+c.max+'，γ 为 '+c.gamma+'，色表为 '+c.lut+'。'};
        }
        case 'image_stack':{
          const {layer,frame,projection}=parse(stack,args);
          if(!layer&&!frame&&!projection)throw Error('请指定层、帧或投影。');
          const t=frame?frame-1:s.t,z=layer?layer-1:s.z;
          if(t>=(d.timepoints?.length??1)||z>=d.planes.length||d.planes.length===1&&projection&&projection!=='Slice')
            throw Error('图像层、帧或投影超出范围。');
          const patch:Partial<Stage>={z,t,projection:projection??(layer?'Slice':s.projection),...(projection?{stainView:'RGB'}:{})};
          v.change(patch);
          const next=await applied(a=>a.s.z===z&&a.s.t===t&&a.s.projection===patch.projection);
          return {text:'第 '+(next.s.t+1)+' 帧，第 '+(next.s.z+1)+' 层，'+next.s.projection+'。定量使用单层数据。'};
        }
        case 'image_roi':
        case 'image_wand':{
          const roi=createRegion(v,args,name==='image_wand');
          const rois=[...s.rois,roi];
          v.rois(rois);v.setTab('ROIs');
          const next=await applied(a=>a.s.rois===rois&&a.selected===rois.length-1);
          return {text:'已创建第 '+rois.length+' 个选区。'+measurement(next,roi)};
        }
        case 'image_select_roi':{
          const p=parse(select,args),i=roiIndex(v,p.roi);
          const {name,visible,background}=p;
          const r={...s.rois[i]};
          if(name)r.name=name;
          if(visible!==undefined)r.hidden=!visible;
          if(background!==undefined)r.background=background;
          const changed=name||visible!==undefined||background!==undefined;
          if(p.focus&&!camera.bpTarget)throw Error('图像视口尚未就绪。');
          if(changed)v.change({rois:s.rois.with(i,r)});
          v.select(i);v.setTab('ROIs');
          if(p.focus)camera.current(r);
          const next=await applied(a=>a.selected===i&&(!changed||a.s.rois[i]===r));
          return {text:'已选择第 '+(next.selected+1)+' 个选区。'+measurement(next,next.s.rois[i])};
        }
        case 'image_remove_roi':{
          const i=roiIndex(v,parse(remove,args).roi);
          const rois=s.rois.filter((_,j)=>j!==i);
          v.rois(rois);
          const next=await applied(a=>a.s.rois===rois);
          return {text:'已删除第 '+(i+1)+' 个选区，剩余 '+next.s.rois.length+' 个。'};
        }
        case 'image_measure':{
          const p=parse(quantify,args),ch=channelIndex(v,p.channel);
          if(p.roi&&p.whole)throw Error('选区和整层只能选一个。');
          const i=p.whole?-1:p.roi?roiIndex(v,p.roi):v.selected;
          v.setCh(ch);v.select(i);v.u.setQuant(true);
          const next=await applied(a=>a.ch===ch&&a.selected===i&&a.u.quant);
          return {text:measurement(next,next.s.rois[i])};
        }
        case 'image_zoom':{
          const {mode,roi,percent}=parse(zoom,args);
          if(!camera.bpTarget||!camera.bpZoom)throw Error('图像视口尚未就绪。');
          if((mode==='percent')!==(percent!==undefined)||roi&&mode!=='roi')throw Error('缩放模式和参数不匹配。');
          if(percent!==undefined)camera.bpZoom(percent/100);
          else if(mode==='roi')camera.current(s.rois[roiIndex(v,roi)]);
          else camera.current(mode==='in'?'+':mode==='out'?'-':mode);
          return {text:'缩放目标为 '+Number((camera.bpTarget().zoom*100).toFixed(2))+'%。'};
        }
        case 'image_tool':{
          const {tool}=parse(drawing,args);
          if((tool==='Band'||tool==='Lane')&&d.mode!==modes[0])throw Error('只有凝胶或印迹图能用这个工具。');
          v.setTool(tool);
          const next=await applied(a=>a.tool===tool);
          return {text:'已切换到 '+next.tool+'。'};
        }
        case 'image_export':
          return run(parse(output,args).format==='csv'?'quantification-csv':'annotated-png');
        default:throw Error('当前图像没有这个操作。');
      }
    },
  };
}
