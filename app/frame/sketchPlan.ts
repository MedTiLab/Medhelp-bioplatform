import {fitLabel} from '../shared/diagramText.ts';
import {skipDrawing} from '../shared/diagram.ts';

// Map explicit user-provided chains to editable objects.
type Part=Record<string,unknown>;
const navy='#183247';
const arrow=(from:string,to:string,stroke='#116C73',strokeWidth=4)=>({from,to,head:'arrow',stroke,strokeWidth});

// For a user-provided chain, only lay out the supplied labels and directions.
// Free-form descriptions go to Pi, which can use the full native spec.
export function drawingPlan(input:string){
  const q=input.trim().replace(/[。！!]+$/,'');
  if(skipDrawing.test(q.split(/[：:]/,1)[0])||/[?？“”「」"]|(?:仅|只)(?:分析|阅读|解释)|^请?把|^请?将/.test(q))return;
  const command=q.replace(/^(?:(?:请|麻烦|你|能不能|能|可以|直接|帮我|给我|帮忙|我想要|我想|为我|重新|再|用中文)\s*)+/,'');
  const subject=command.replace(/^(?:绘制|生成|创建|制作|做|画出|画)(?:个|一张|一个|一幅|一下)?\s*/,'');
  if(subject===command&&!/^(?:流程|机制|示意|通路)图[：:]/.test(q))return;
  const chain=/^(?:(?:流程|机制|示意|通路)图[：:]?\s*)?([^\n]+(?:→|->)[^\n]+)$/.exec(subject);
  if(!chain)return;
  const labels=chain[1].split(/\s*(?:→|->)\s*/).map(s=>s.trim());
  if(labels.length>10||labels.some(s=>!s||s.length>36))return;
  const objects:Part[]=[],connections:Part[]=[];
  for(const [i,text] of labels.entries()){
    const x=220+460*i;
    objects.push({id:'step'+i,shape:'rect',x,y:180,width:336,height:218,fill:i%2?'#EDF3FB':'#E3F3F0'},
      {id:'label'+i,x,y:180,width:310,fill:navy,bold:true,align:'center',...fitLabel(text,310,194,32,true)});
    if(i)connections.push(arrow('step'+(i-1),'step'+i));
  }
  return {title:labels.join(' → ').slice(0,100),width:labels.length*460-20,height:360,background:'#FFFFFF',objects,connections};
}
