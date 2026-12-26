import type {Invocation} from './operationIntent';

type Args=Record<string,unknown>;
const action=(name:string,args:Args):Invocation=>({name:'image_'+name,args});
const digits='零一二三四五六七八九十';
const number=(s:string)=>digits.includes(s)?digits.indexOf(s):Number(s);
const findIndex=(q:string,unit:string)=>{
  const n='(\\d+|[一二三四五六七八九十])';
  const m=q.match(new RegExp('(?:第\\s*'+n+'\\s*个?\\s*(?:'+unit+')|(?:'+unit+')\\s*#?\\s*'+n+')','i'));
  if(!m)return;
  const value=number(m[1]||m[2]);
  if(value<1)throw Error('通道、选区、层和帧都从 1 开始编号。');
  return value;
};

function channelIn(q:string,details:Args){
  const index=findIndex(q,'通道|channel');
  if(index!==undefined)return index;
  const channels=(details.channels??[]) as {channel:number;name:string}[];
  const title=q.toLowerCase().replace(/红色?通道/g,'red').replace(/绿色?通道/g,'green').replace(/蓝色?通道/g,'blue');
  const named=channels.filter(c=>c.name&&title.includes(c.name.toLowerCase()));
  if(named.length>1)throw Error('请每次指定一个通道，可以使用通道编号。');
  if(!named.length&&/通道/.test(q)&&!/当前通道|本通道|全部通道|所有通道/.test(q))
    throw Error('没有识别出通道，请用当前图像中的通道名或编号。');
  return named[0]?.channel;
}

function region(q:string){
  const name=q.match(/(?:命名为|改名为|叫做?|名为)\s*[“"「]?([^”"」,，。]+)[”"」]?/)?.[1]?.trim();
  const body=q.replace(/(?:命名为|改名为|叫做?|名为)\s*[“"「]?[^”"」,，。]+[”"」]?/,'');
  const coords=body.match(/[+-]?(?:\d+\.?\d*|\.\d+)/g)?.map(Number)??[];
  const [x,y,width,height]=coords;
  const extra=name?{name}:{};
  if(/魔棒/.test(q)){
    if(coords.length===2||coords.length===3&&/容差/.test(body))
      return action('wand',{x,y,...extra,...(coords.length===3?{tolerance:width}:{})});
    throw Error('请给出魔棒起点的像素坐标，例如“魔棒 30,40 容差 5%”。');
  }
  const kind=/椭圆/.test(q)?'Oval':/直线|线段/.test(q)?'Line':'Rectangle';
  if(coords.length!==4)throw Error('请给出左上角坐标、宽和高，例如“画矩形选区 20,30,100,80”。');
  if(/(?:到|至|→)\s*[(（]?\s*\d/.test(body)){
    if(kind==='Line')return action('roi',{kind,x,y,width:width-x,height:height-y,...extra});
    return action('roi',{kind,x:Math.min(x,width),y:Math.min(y,height),width:Math.abs(width-x),height:Math.abs(height-y),...extra});
  }
  return action('roi',{kind,x,y,width,height,...extra});
}

// Match explicit local requests. Actual input ranges and availability are
// checked by the native workspace again immediately before applying a change.
export function imageIntent(q:string,details:Args):Invocation|undefined{
  if(!details.loaded||/不要|先别|别(?:删|改|动|画|显示)|不想|不需要|取消操作|如何|怎么|[?？]/.test(q))return;
  q=q.trim().replace(/[。！!]$/,'');
  if(/导出|下载|另存/.test(q)){
    const format=q.match(/png|csv/i)?.[0].toLowerCase();
    if(format&&!/发送|送到|转到/.test(q))return action('export',{format});
    return;
  }
  if(/工具|(?:切换到|切到)(?:选择|平移|矩形|椭圆|直线|多边形|自由手绘|魔棒|泳道|条带)$/.test(q)){
    const tool=[['选择','Select'],['平移','Pan'],['矩形','Rectangle'],['椭圆','Oval'],['直线','Line'],
      ['多边形','Polygon'],['自由手绘','Freehand'],['魔棒','Wand'],['泳道','Lane'],['条带','Band']]
      .find(([key])=>q.includes(key))?.[1];
    if(tool&&!/\d/.test(q))return action('tool',{tool});
  }
  if(/(?:矩形|椭圆|直线|线段|魔棒)/.test(q)&&/画|创建|新建|添加|绘制|魔棒|\d/.test(q))return region(q);
  const roi=findIndex(q,'选区|ROI')??(/当前选区|所选区域/.test(q)?(details.selectedRoi as {roi:number}|null)?.roi:undefined);
  if(/删除|移除/.test(q)&&/选区|ROI/i.test(q)){
    if(!roi)throw Error('请指定要删除的选区编号。');
    return action('remove_roi',{roi});
  }
  if(/测量|测一下|测强度|平均强度|像素均值/.test(q)&&!/泳道|条带/.test(q)){
    const channel=channelIn(q,details);
    if(/选区|ROI/i.test(q)&&!roi&&!details.selectedRoi)throw Error('请先创建或指定要测量的选区。');
    return action('measure',{...(roi?{roi}:{}),...(channel?{channel}:{}),...(/整张|整层|全图/.test(q)?{whole:true}:{})});
  }
  if(roi&&/选择|选中|聚焦|定位|显示|隐藏|改名|命名|背景/.test(q)){
    const name=q.match(/(?:命名|改名)(?:为|成)?\s*[“"「]?([^”"」,，。]+)[”"」]?/)?.[1]?.trim();
    return action('select_roi',{roi,...(name?{name}:{}),...(/聚焦|定位/.test(q)?{focus:true}:{}),
      ...(/显示|隐藏/.test(q)?{visible:!q.includes('隐藏')}:{}),...(/背景/.test(q)?{background:!q.includes('取消')}:{})});
  }
  if(/缩放|放大|缩小|适应窗口|适合窗口|显示全图|原始像素|原始大小/.test(q)){
    const percent=q.match(/(-?\d+(?:\.\d+)?)\s*[%％]/);
    if(percent)return action('zoom',{mode:'percent',percent:Number(percent[1])});
    if(roi)return action('zoom',{mode:'roi',roi});
    if(/\d/.test(q))throw Error('请用百分比指定目标大小，例如“缩放到 150%”。');
    if(/适应|适合|全图/.test(q))return action('zoom',{mode:'fit'});
    if(/原始/.test(q))return action('zoom',{mode:'native'});
    if(/放大|缩小/.test(q))return action('zoom',{mode:q.includes('缩小')?'out':'in'});
    return;
  }
  if(/对比度|亮度|显示范围|伽马|gamma|γ|色表|LUT/i.test(q)){
    const channel=channelIn(q.split(/色表|LUT/i)[0],details);
    const args:Args=channel?{channel}:{};
    const range=q.match(/(?:范围|对比度|亮度)\D*?(-?\d+(?:\.\d+)?)\s*(?:至|到|[-~，,－–—])\s*(-?\d+(?:\.\d+)?)/);
    if(range){args.min=Number(range[1]);args.max=Number(range[2]);}
    const preset=/自动/.test(q)?'auto':/重置|复原/.test(q)?'reset':/全范围/.test(q)?'full':null;
    if(preset)args.preset=preset;
    const gamma=q.match(/(?:伽马|gamma|γ)[^\d-]*(-?\d+(?:\.\d+)?)/i);
    if(gamma)args.gamma=Number(gamma[1]);
    const lut=q.match(/(?:色表|lut)\s*(?:换成|改成|设为|改为|为|=)?\s*([a-z-]+)/i);
    if(lut)args.lut=lut[1].toLowerCase();
    if(preset||range||gamma||lut)return action('contrast',args);
    throw Error('可输入“自动调整对比度”“显示范围 10 到 200”或“gamma 1.2”。');
  }
  const layer=findIndex(q,'层|Z'),frame=findIndex(q,'帧');
  const projection=/最大(?:强度)?投影|MIP/i.test(q)?'MIP':/平均投影/.test(q)?'Mean':/求和投影/.test(q)?'Sum'
    :/标准差投影/.test(q)?'StdDev':/单层|取消投影/.test(q)?'Slice':undefined;
  if(layer||frame||projection)return action('stack',{...(layer?{layer}:{}),...(frame?{frame}:{}),...(projection?{projection}:{})});
  if(/显示|隐藏|只看|单独看|切换到|选择|打开|关掉/.test(q)){
    const all=/所有通道|全部通道/.test(q);
    const channel=all?details.channel:channelIn(q,details);
    if(all&&/隐藏|关掉/.test(q))throw Error('请指定一个要隐藏的通道。');
    const display=all?'all':/隐藏|关掉/.test(q)?'hide':/只看|单独|只显示|仅显示/.test(q)?'solo':/显示|打开/.test(q)?'show':null;
    if(channel)return action('channel',{channel,...(display?{display}:{})});
  }
}
