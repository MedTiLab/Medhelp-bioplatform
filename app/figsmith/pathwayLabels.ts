import {makeConnector,insertEdits} from '@figsmith/web/scene/factory';
import {applyEdits} from '@figsmith/web/scene/store';
import {creditFor} from '@figsmith/web/catalog/catalog';
import type {Pathway} from '../shared/pathway';
import {connectorPath} from '@figsmith/web/render/displayList';
import {parentMap,textLocalBox,worldBounds} from '@figsmith/web/scene/geometry';
import {mm3} from '@figsmith/web/scene/canonical';
import type {Box,FigSmithDocV1,TextNode} from '@figsmith/web/scene/types';

// The desktop composer routes around icons, but its connector pass excludes
// captions. Check the actual web renderer's paths before committing the draft.
// Only captions move. All ports, interactions, and native objects stay intact.
export function placeLabels(doc:FigSmithDocV1){
  const pm=parentMap(doc),scale=5,{widthMm:w,heightMm:h}=doc.artboard;
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(w*scale);
  canvas.height=Math.ceil(h*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.scale(scale,scale);
  ctx.lineWidth=1.8;
  const reserve=(b:Box)=>ctx.fillRect(b.x-0.8,b.y-0.8,b.w+1.6,b.h+1.6);
  const labels:TextNode[]=[];
  for(const node of Object.values(doc.nodes)){
    if(node.type==='connector'){
      const path=connectorPath(doc,node,pm);
      if(path)ctx.stroke(new Path2D(path.path.map(cmd=>cmd.join(' ')).join(' ')));
    }else if(node.type==='text'&&node.id.startsWith('c.label.')){
      labels.push(node);
    }else{
      const bounds=worldBounds(doc,node.id,pm);
      if(bounds)reserve(bounds);
    }
  }
  const available=({x,y,w:width,h:height}:Box)=>{
    if(x<2||y<2||x+width>w-2||y+height>h-2)return false;
    const mask=ctx.getImageData(Math.floor(x*scale),Math.floor(y*scale),Math.ceil(width*scale)+1,Math.ceil(height*scale)+1);
    return !mask.data.some((v,i)=>i%4===3&&v);
  };
  const warnings:string[]=[];
  for(const n of labels){
    // The first render can precede the web font load. Bound CJK fallback
    // glyphs as well as the native editor's cached text measurements.
    const b=textLocalBox(n),current=worldBounds(doc,n.id,pm)!;
    ctx.font='100px Arial, sans-serif';
    const measured=ctx.measureText(n.runs.map(r=>r.text).join('')).width*n.fontPt*25.4/7200;
    const grow=Math.max(0,measured+0.5-b.w);
    const shift=n.align==='center'?grow/2:n.align==='right'?grow:0;
    b.w+=grow;b.x-=shift;current.w+=grow;current.x-=shift;
    const icon=worldBounds(doc,n.id.replace('c.label.','c.icon.'),pm);
    if(!icon||available(current)){reserve(current);continue;}
    const cx=icon.x+icon.w/2,cy=icon.y+icon.h/2;
    const dx=(icon.w+b.w)/2+1.4,dy=(icon.h+b.h)/2+1.5;
    const spots=[[0,dy],[0,-dy],[dx,0],[-dx,0],[dx,dy],[-dx,dy],[dx,-dy],[-dx,-dy]];
    const dest=spots.map(([x,y])=>({x:cx+x-b.w/2,y:cy+y-b.h/2,w:b.w,h:b.h})).find(available);
    if(!dest){warnings.push(n.runs.map(r=>r.text).join(''));reserve(current);continue;}
    n.originMm=[mm3(dest.x-b.x),mm3(dest.y-b.y)];
    reserve(dest);
  }
  return warnings;
}

// For an edge the desktop composer could not route, try the editor's other
// ports. Score actual FigSmith paths, including their signed curve bends.
export function completeConnectors(doc:FigSmithDocV1,plan:Pathway){
  const pm=parentMap(doc),nodes=Object.values(doc.nodes);
  const existing=nodes.filter(n=>n.type==='connector');
  const blocked=nodes.filter(n=>n.type==='icon'||n.type==='text'&&!n.id.startsWith('c.label.'))
    .map(n=>({id:n.id,...worldBounds(doc,n.id,pm)!}));
  const ports=['west','east','north','south'];
  const used=new Set(existing.flatMap(e=>[e.from.nodeId+e.from.port,e.to.nodeId+e.to.port]));
  const {widthMm:w,heightMm:h}=doc.artboard;
  for(const edge of plan.edges){
    const a='c.icon.'+edge.from,b='c.icon.'+edge.to;
    const found=existing.findIndex(c=>c.from.nodeId===a&&c.to.nodeId===b&&c.kind===edge.kind);
    if(found!==-1){existing.splice(found,1);continue;}
    let score=Infinity,best:ReturnType<typeof makeConnector>|undefined;
    for(const start of ports)for(const end of ports)for(const bendMm of [0,5,-5,10,-10,16,-16,23,-23,31,-31]){
      const c=makeConnector(doc,{nodeId:a,port:start},{nodeId:b,port:end},edge.kind,bendMm?'curve':'straight',{bendMm});
      const path=connectorPath(doc,c,pm);
      if(!path)continue;
      const line=document.createElementNS('http://www.w3.org/2000/svg','path');
      line.setAttribute('d',path.path.map(cmd=>cmd.join(' ')).join(' '));
      const length=line.getTotalLength();
      let cost=length+Number(used.has(a+start))*12+Number(used.has(b+end))*12;
      if(cost>=score)continue;
      for(let d=0.5;d<length;d+=0.5){
        const {x,y}=line.getPointAtLength(d);
        if(x<2||y<2||x>w-2||y>h-2){cost=Infinity;break;}
        for(const box of blocked){
          // Manifest ports lie on the artwork, inset from its padded box.
          if(box.id===a&&d<=2.5||box.id===b&&length-d<=2.5)continue;
          const margin=box.id===a||box.id===b?-0.1:0.8;
          if(x>box.x-margin&&x<box.x+box.w+margin&&y>box.y-margin&&y<box.y+box.h+margin)cost+=500;
        }
        if(cost>=score)break;
      }
      if(cost<score){score=cost;best=c;}
    }
    if(!best||score>=500)throw Error('连线 '+edge.from+' → '+edge.to+' 无法避开图标，原图未变。');
    used.add(a+best.from.port);used.add(b+best.to.port);
    doc=applyEdits(doc,insertEdits(doc,best),creditFor);
  }
  if(existing.length)throw Error('原生图中出现了计划外的连线，原图未变。');
  return doc;
}
