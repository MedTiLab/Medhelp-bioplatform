import {drawingPlan} from './sketchPlan';
import {imageIntent} from './imageIntent';
import type { ToolOperation } from '../shared/bridge';

type Args = Record<string,unknown>;
export interface Invocation { name:string; args:Args }
const invoke=(name:string,args:Args={}):Invocation=>({name,args});
const numeric=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
function value(text:string) {
  const s=text.trim();
  if (!s || /^(NA|null)$/i.test(s)) return null;
  if (!numeric.test(s) || !Number.isFinite(Number(s))) throw Error('不能把“'+text+'”作为数值。请填写数字或留空。');
  return Number(s);
}
function cells(line:string) {
  const sep=line.includes('\t')?'\t':line.includes('，')?'，':line.includes(',')?',':/\s+/;
  return line.split(sep).map(s=>s.trim());
}
function plotTable(tool:string,q:string){
  const lines=q.split(/\r?\n/);
  if(lines.length<2)return;
  const intro=/^(?:(?:用|把|这段|下面的|以下|CSV|数据|表格|建表|并|和|粘贴|生成|一张|做|画|绘制|作|图|柱状|散点|折线|热图|\s)+)[：:]?$/i.test(lines[0])?lines.shift()!:'';
  if(lines.length<2||!/[\t,]/.test(lines[0])||!/[\t,]/.test(lines[1]))return;
  const chart=/柱状/.test(intro)?'bar':/折线/.test(intro)?'line':/散点/.test(intro)?'scatter':/热图/.test(intro)?'heatmap':undefined;
  return invoke(tool==='sigcurve'?'stats_plot_table':'figure_plot_table',{table:lines.join('\n'),...(chart?{chart}:{})});
}
// Quoted labels must match one current layer exactly. Never infer a layer
// number from display order or silently choose between duplicate labels.
export function sketchIntent(command:string,details:Args){
  const q=command.trim().replace(/^(?:请|帮我|麻烦)+/,'').replace(/[。！!]$/,'');
  const drawing=drawingPlan(q);
  if(drawing)return invoke('sketch_draw',drawing);
  const search=/^(?:搜索|查找|找)(?:一下)?图标[：:\s]*(.+)$/.exec(q);
  if(search)return invoke('sketch_icons',{query:search[1]});
  if(/^(?:读取|查看|列出)(?:当前|全部)?(?:图层|画板|示意图图层)$/.test(q))return invoke('sketch_read');
  const template=/^(?:打开|载入|加载)(三面板|细胞结构)(?:图|示意图)?(?:模板|样例|示例)$/.exec(q);
  if(template)return invoke('sketch_template',{id:template[1]==='三面板'?'layout':'cell'});
  const edit=/^(?:把|将)?(?:文字|图层)?[“"「]([^”"」]+)[”"」]\s*(?:(?:改为|改成|替换为)\s*[“"「]([^”"」]+)[”"」]|(?:移到|移动到)\s*(\d+(?:\.\d+)?)\s*[,，]\s*(\d+(?:\.\d+)?))$/.exec(q);
  if(!edit)return;
  const layers=Array.isArray(details.layers)?details.layers:[];
  const compact=(s:string)=>s.replace(/\s+/g,'');
  const matches=layers.filter(l=>l.text&&!l.truncated&&compact(l.text)===compact(edit[1]));
  if(matches.length!==1||details.total!==layers.length)throw Error('没有找到唯一的同名文字，请先读取图层，再按图层编号修改。');
  return invoke('sketch_edit',{id:matches[0].id,...(edit[2]?{text:edit[2]}:{x:Number(edit[3]),y:Number(edit[4])})});
}

function figure(q:string,model:boolean){
  const icons=q.match(/^(?:查找?|搜索|找一下|找)图标[：:\s]*(.+)$/);
  if(icons)return invoke('figure_icons',{query:icons[1]});
  if(/^(?:读取|查看|打开)?(?:当前)?(?:画板|组图内容|成品预览)$/.test(q))return invoke('figure_read');
  const format=q.match(/^导出(?:当前)?(?:组图|图形|画板)?(?:为)?\s*(svg|png)$/i);
  if(format)return invoke('figure_export',{format:format[1].toLowerCase()});
  // A short, deterministic syntax for user-supplied labels. Each input row
  // is its own panel, with no interpretation or replacement of its text.
  const rows=q.match(/^(?:新建|绘制|画)(?:一张)?(?:双面板|两面板)?流程图[：:\s]+([\s\S]+)$/)?.[1].split(/\r?\n/);
  if(!rows||model)return;
  const add:Args[]=[];
  if(rows.length>2)throw Error('本地流程图支持一到两个面板，每行一个。');
  for(const [i,line] of rows.entries()){
    const match=/^(.+?)[：:]\s*(.+?)\s*(?:→|->)\s*(.+)$/.exec(line);
    if(!match)throw Error('请按“标题：起点 → 终点”输入，每个面板一行。');
    const [,title,from,to]=match, key=i?'b':'a';
    const box={type:'rect',in:key,y:12,w:32,h:16,corner:2,size:9,stroke:'none',fill:i?'#FFE4AC':'#E2EFFD',color:i?'#734716':'#224D87'};
    add.push({type:'panel',key,letter:key,x:i?97:6,y:6,w:80,h:32},
      {type:'text',in:key,x:8,y:0,text:title,size:12,bold:true,color:box.color},
      {...box,key:key+'1',x:1,text:from},{...box,key:key+'2',x:47,text:to},
      {type:'arrow',from:key+'1',to:key+'2',stroke:box.color});
  }
  return invoke('figure_draw',{new:{width:rows.length===2?183:92,height:42,preset:rows.length===2?'nature-2col':'nature-1col'},add});
}

function stats(q:string, details:Args) {
  const used=new Set((details.tables as {name:string}[]??[]).map(t=>t.name));
  let fresh='Data';
  for(let i=2;used.has(fresh);i++)fresh='Data '+i;
  const add=/^(?:加数据|添加数据|录入数据|新建(?:数据)?表|创建(?:数据)?表|导入数据|追加(?:数据|行)?)[：:\s]*/.exec(q);
  if (add) {
    const rest=q.slice(add[0].length);
    if (/^追加/.test(q)) return invoke('stats_append_rows',{rows:rest.split(/[\n；;]/).map(row=>cells(row).map(value))});
    const groups=rest.split(/[\n；;]/).map(row=>/^([^:：]+)[：:](.+)$/.exec(row));
    if (groups.length && groups.every(group=>!!group)) {
      const data=groups.map(g=>cells(g![2].trim()).map(value));
      const rows=Array.from({length:Math.max(...data.map(a=>a.length))},(_,i)=>data.map(a=>a[i]??null));
      return invoke('stats_create_table',{name:fresh,columns:groups.map(g=>g![1].trim()),rows});
    }
    const lines=rest.split(/\r?\n/);
    if (lines.length<2) throw Error('请在第一行写列名，下一行开始粘贴数据。列之间用逗号或制表符分隔。');
    const name=lines.length>2 && cells(lines[0]).length===1 && cells(lines[1]).length>1?lines.shift()!.trim():fresh;
    const columns=cells(lines.shift()!);
    const rows=lines.map(row=>cells(row).map(value));
    if (rows.some(row=>row.length!==columns.length)) throw Error('每行的列数要和列名一致。');
    return invoke('stats_create_table',{name,columns,rows});
  }
  const edit=/第?(\d+)行第?(\d+)列(?:改为|设为|改成|=)(.+)$/.exec(q);
  if (edit) return invoke('stats_set_cell',{row:Number(edit[1]),column:Number(edit[2]),value:value(edit[3])});
  const select=/^(?:切换到|选择|打开)(?:数据)?表[：:\s]*(.+)/.exec(q);
  if(select)return invoke('stats_select_table',{table:select[1]});
  if(/(?:提取|复制|查看|写出|生成|读取)?(?:Methods|方法学段落|方法段落|统计方法描述)$/i.test(q))return invoke('stats_methods');
  if(/^(?:查看|读取|显示)?(?:分析结果|统计结果)$/.test(q))return invoke('stats_results');
  const tests:[RegExp,string][]=[
    [/描述(?:性)?统计/,'descriptive'],[/正态性|方差齐性/,'assumptions'],[/单样本\s*t/i,'one_sample_t'],
    [/非配对\s*t|独立样本\s*t|student/i,'student_t'],[/配对\s*t/i,'paired_t'],[/welch\s*t/i,'welch_t'],
    [/mann[ -]?whitney/i,'mann_whitney'],[/wilcoxon/i,'wilcoxon_signed_rank'],[/kruskal/i,'kruskal_wallis'],
    [/welch.*(?:方差|anova)/i,'welch_anova'],[/双因素方差|two.way anova/i,'two_way_anova'],
    [/单因素方差|one.way anova/i,'one_way_anova'],[/线性回归|线性拟合/,'linear'],[/卡方/,'chi_square'],
    [/fisher/i,'fisher_exact'],[/pearson/i,'pearson'],[/spearman/i,'spearman'],[/kendall/i,'kendall'],
    [/主成分分析|\bpca\b/i,'pca'],[/\broc\b/i,'roc']
  ];
  const method=tests.find(([regex])=>regex.test(q))?.[1];
  if(method) {
    const alpha=q.match(/(?:α|alpha|显著性水平)\s*(?:=|为)?\s*([.\d]+)/i)?.[1];
    const args:Args={method};
    if(alpha)args.alpha=value(alpha);
    const mean=q.match(/(?:假设(?:均)?值|μ|均值|与|和)\s*(?:=|为)?\s*(-?[.\d]+)/i)?.[1];
    if(mean&&method==='one_sample_t')args.hypotheticalMean=value(mean);
    const pair=q.match(/第?(\d+)列?(?:和|与|、)第?(\d+)列/);
    if(pair)args.columns=[Number(pair[1]),Number(pair[2])];
    const post=q.match(/tukey|dunn|games[_ -]howell|bonferroni|sidak/i);
    if(post)args.postHoc=post[0].toLowerCase().replace(/[- ]/,'_');
    return invoke('stats_analyze',args);
  }
  const representation=[['小提琴','violin_points'],['箱线','box_points'],['箱型','box_points'],['柱状','bar_only'],['柱形','bar_only'],
    ['云雨','raincloud'],['散点','points_mean_sd'],['前后对照','before_after']].find(([tag])=>q.includes(tag))?.[1];
  const errorBar=q.match(/SEM|SD|CI95|IQR|range/i)?.[0].toLowerCase();
  if(representation || errorBar || /新建图|作图|绘图|画图/.test(q)) {
    const args:Args={};
    if(representation)args.representation=representation;
    if(errorBar)args.errorBar=errorBar;
    return invoke(/改|换|设置|调整/.test(q)?'stats_update_plot':'stats_create_plot',args);
  }
}
function flow(q:string, details:Args) {
  if(/补偿/.test(q)){
    const matrix=q.match(/^(?:启用|设置|应用)?补偿矩阵[：:\s]*([^\n]+)\n([\s\S]+)$/);
    if(matrix)return invoke('flow_compensation',{enabled:true,channels:cells(matrix[1]),matrix:matrix[2].split(/\r?\n/).map(row=>cells(row).map(value))});
    if(/取消|关掉|关闭|停用/.test(q))return invoke('flow_compensation',{enabled:false});
    if(/开启|打开|使用|启用|应用|恢复/.test(q)&&!/[\d[\]]/.test(q))return invoke('flow_compensation',{enabled:true});
  }
  if(/应用.*(?:建议|门)|接受.*(?:门|建议)/.test(q))return invoke('flow_apply_gates');
  if(/自动(?:设|圈|划)门|建议.*门/.test(q))return invoke('flow_propose_gates');
  if(/导出/.test(q)){
    const format=q.match(/svg|pdf|png/i)?.[0].toLowerCase();
    if(format)return invoke('flow_export_figure',{format});
  }
  if(/双联|组图|排版/.test(q))return invoke('flow_make_figure',{mode:/双联/.test(q)?'pair':/直方/.test(q)?'histogram':'plot'});
  const names=(key:string)=>(details[key] as {name:string;id?:string;index?:number}[]??[])
    .filter(item=>item.name&&q.toLowerCase().includes(item.name.toLowerCase()))
    .sort((a,b)=>q.toLowerCase().indexOf(a.name.toLowerCase())-q.toLowerCase().indexOf(b.name.toLowerCase()));
  if(/选择|切换|查看|回到/.test(q)){
    const sample=names('samples'),gates=names('gates');
    if(sample.length===1)return invoke('flow_select',{sample:sample[0].index});
    if(/全部事件|根群/.test(q))return invoke('flow_select',{gateId:'root'});
    if(gates.length===1)return invoke('flow_select',{gateId:gates[0].id});
  }
  const channels=names('channels');
  const axes:Args={};
  if(channels[0])axes.x=channels[0].name;
  if(channels[1])axes.y=channels[1].name;
  if(/矩形门|区间门|范围门|象限门|多边形门|椭圆门/.test(q)) {
    const name=q.match(/(?:命名为|名称|叫做?|名为|门)\s*[“"「]([^”"」]+)[”"」]/)?.[1];
    const coords=q.replace(/[“"「][^”"」]+[”"」]/g,'').split(/门/).at(-1)!;
    const points=coords.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g)?.map(Number)??[];
    const args:Args={...axes,space:/原始/.test(q)?'raw':'display',name:name||'Gate'};
    const [a,b,c,d]=points;
    if(/椭圆门/.test(q)&&points.length===4)return invoke('flow_add_gate',{...args,type:'ellipse',cx:a,cy:b,rx:c,ry:d});
    if(/矩形门/.test(q)&&points.length===4) return invoke('flow_add_gate',{...args,type:'rectangle',xMin:a,xMax:b,yMin:c,yMax:d});
    if(/区间门|范围门/.test(q)&&points.length===2) return invoke('flow_add_gate',{...args,type:'range',min:a,max:b});
    if(/象限门/.test(q)&&points.length===2) return invoke('flow_add_gate',{...args,type:'quadrant',cx:a,cy:b});
    if(/多边形门/.test(q)&&points.length>=6&&points.length%2===0)
      return invoke('flow_add_gate',{...args,type:'polygon',vertices:points.flatMap((v,i)=>i%2?[]:[[v,points[i+1]]])});
    throw Error('请给出圈门坐标。矩形门按 X 下限、X 上限、Y 下限、Y 上限填写，原始值请注明“原始”。');
  }
  const type=[['密度','density'],['散点','dot'],['等高','contour'],['直方','histogram'],['斑马','zebra'],['山脊','ridge']].find(([k])=>q.includes(k))?.[1];
  if(type||channels.length&&/主图|坐标轴/.test(q))return invoke('flow_set_plot',{...axes,...(type?{type}:{})});
}

// Only resolve explicit, recognizable requests. The tool still checks all
// arguments against its live store after the user approves the preview.
export function offlineOperation(tool:string, ask:string, details:Args, available:ToolOperation[], {explicit=false}={}) {
  const q=ask.replace(/^(?:请|帮我|麻烦|先|我想要?)+/,'').trim().replace(/[。！!]$/,'');
  if(/不要|先别|不想|别做|不做|不要执行|能否|如何|怎么|[?？]/.test(q))return;
  const direct=/^\/?([a-z][\w]+)\s*(\{[\s\S]*\})$/.exec(q);
  const op=direct?invoke(direct[1],JSON.parse(direct[2])):
    /^(?:查看|显示|获取|读取)?(?:当前)?(?:页面截图|截图|页面画面)$/.test(q)?invoke('page_picture'):
    /^(?:查看|显示|获取|读取)?(?:当前)?(?:正文|页面内容|页面正文|页面控件)$/.test(q)?invoke('page_content'):
    tool==='flowcyto'&&!explicit?flow(q,details):
    tool==='sigcurve'?plotTable(tool,q)??(explicit?undefined:stats(q,details)):
    tool==='figsmith'?plotTable(tool,q)??figure(q,explicit):
    tool==='pixelogy'&&!explicit?imageIntent(q,details):undefined;
  if(op&&available.some(o=>o.name===op.name))return op;
}
