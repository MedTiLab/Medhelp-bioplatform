// Use the same font as the native compiler. Keep words together and attach
// punctuation to the previous word before balancing multiline labels.
export function fitLabel(input:string,width:number,height:number,size:number,bold:boolean){
  const ctx=document.createElement('canvas').getContext('2d')!;
  const text=input.replace(/\s+/g,' ').trim();
  const tokens=text.match(/(?:[\p{Script=Latin}\p{N}_β.\-–]+|.)[，、。；：？！）】,;:!?)]*/gu)??[];
  for(let px=size;px>=14;px--){
    ctx.font=(bold?'bold ':'')+px+'px Helvetica, Arial, sans-serif';
    const measure=(t:string)=>ctx.measureText(t).width;
    const limit=width-10;
    if(measure(text)>limit*Math.floor(height/(px*1.36))+px)continue;
    function wrap(max:number){
      const lines:string[]=[];
      let row='';
      for(const word of tokens){
        if(row&&measure(row+word)>max){lines.push(row.trim());row='';}
        if(row||word.trim())row+=word;
      }
      if(row)lines.push(row.trim());
      return lines;
    }
    let lines=wrap(limit);
    if(lines.length*px*1.36>height||lines.some(s=>measure(s)>limit))continue;
    if(lines.length>1){
      let min=measure(text)/lines.length,max=limit;
      while(max-min>2){
        const mid=(min+max)/2;
        const candidate=wrap(mid);
        if(candidate.length<=lines.length){lines=candidate;max=mid;}
        else min=mid;
      }
    }
    return {text:lines.join('\n'),fontSize:px};
  }
  throw Error('标注过长，无法放入画板。原图未改变。');
}
