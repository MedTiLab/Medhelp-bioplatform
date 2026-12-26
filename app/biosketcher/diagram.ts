import type {z} from 'zod/v4';
import type {Sketch} from './operations';
import {drawing} from './draw';

import {diagramPlan as plan} from '../shared/diagram';
import {fitLabel as fit} from '../shared/diagramText';
export {plan};
const ink='#15324B',blue='#116F79',grey='#465E72',red='#A6403B';
const parts=(value:string)=>value.split(/\s*[|｜]\s*/).map(x=>x.trim());

// Prefer exact names or whole synonyms from the packaged index. Matching
// only the last word would confuse e.g. B cells with unrelated cell types.
function matchIcon(app:Sketch,term:string){
  const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const key=normalize(term);
  if(!key)return;
  const exact=(s:string)=>s===key||s+'s'===key||s===key+'s';
  let file,score=0;
  for(const icon of app.lib.search(key)){
    if(!['cc0','pd'].includes(icon.license))continue;
    const name=normalize(icon.name);
    const tags=(icon as {tags?:string}).tags?.split(',').map(normalize)??[];
    const rank=exact(name)?6:tags.some(exact)?5:name.startsWith(key+' ')?4:0;
    if(!rank)continue;
    const value=rank+(icon.file.startsWith('original/')?2:0);
    if(value>score){score=value;file=icon.file;}
  }
  return file;
}

// One layout for any topic. A model only supplies labels, relationships and
// search words. All geometry, asset resolution and editable layers stay local.
export function layout(app:Sketch,{title,stages,mechanisms,note}:z.infer<typeof plan>){
  const width=1800,span=1700/stages.length;
  const height=620+(mechanisms.length?100+mechanisms.length*116:0)+(note?96:0);
  const objects:Record<string,unknown>[]=[],connections:Record<string,unknown>[]=[];
  const text=(id:string,value:string,x:number,y:number,w:number,h:number,size:number,fill=ink,bold=false,align='center')=>{
    objects.push({id,x,y,width:w,fill,bold,align,...fit(value,w,h,size,bold)});
  };
  const rule=(id:string,y:number,color='#C7D8E1',strokeWidth=2)=>objects.push({id,points:[[65,y],[1735,y]],stroke:color,strokeWidth});
  const arrow=(from:string,to:string,stroke=blue)=>connections.push({from,to,head:'arrow',strokeWidth:4,stroke});
  text('title',title,900,77,1666,108,51,ink,true,'left');
  rule('header',150,blue,4);
  for(const [i,stage] of stages.entries()){
    const [name,description,term]=parts(stage);
    const x=50+(i+.5)*span;
    const id='stage'+i,icon=matchIcon(app,term||'');
    if(icon)objects.push({id,x,y:300,icon,size:Math.min(span*.6,235)});
    else{
      objects.push({id,x,y:300,shape:'ellipse',width:162,height:162,fill:'#E4F2F2'});
      text('number'+i,String(i+1),x,300,130,96,62,blue,true);
    }
    if(i)arrow('stage'+(i-1),id);
    text('name'+i,name,x,466,span-30,85,34,i===stages.length-1?red:ink,true);
    if(description)text('detail'+i,description,x,551,span-24,83,26,grey);
  }
  if(mechanisms.length){
    rule('section',614);
    for(const [i,v] of ['起始因素','作用过程','主要效应'].entries())
      text('head'+i,v,309+i*591,672,446,55,27,blue,true);
    for(const [i,path] of mechanisms.entries()){
      const row=parts(path);
      if(row.length!==3||row.some(x=>!x))throw Error('每条路径需要三个完整的标注。原图未改变。');
      const y=763+i*116;
      for(const [j,v] of row.entries()){
        const id='r'+i+'c'+j;
        text(id,v,309+j*591,y,445,98,30,j===1?blue:ink,j===0);
        if(j)arrow('r'+i+'c'+(j-1),id,grey);
      }
    }
  }
  if(note){
    rule('footer',height-100);
    text('note',note,900,height-51,1665,76,23,grey,false,'left');
  }
  return drawing.parse({title,width,height,objects,connections});
}
