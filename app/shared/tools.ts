import installed from './installed.json' with {type:'json'};
import examples from '../pages/examples.json' with {type:'json'};
import {onlineDemo} from './edition.ts';
export const GROUPS = ['测量','分子和序列','组学','统计和图表','出图'] as const;
const HOME = ['figsmith','biosketcher','pixelogy','flowcyto','cytocount','scidigitizer','pstash','bondsmith','sigcurve','gelfigure','blotfigure'];
export interface ToolInfo {
  place:'home'|'more'; id:string; name:string; app:string; group:string; description:string; icon:string; ready:boolean;
}
function tool(group:number,id:string,name:string,app:string,description:string,icon:string): ToolInfo {
  return {id,name,app,description,icon,group:GROUPS[group],ready:Object.hasOwn(installed,id)&&(!onlineDemo||Object.hasOwn(examples,id)),
    place:HOME.includes(id)?'home':'more'};
}
export const TOOLS = [
  tool(0,'pixelogy','图像','Pixelogy','测量显微图像，分析感兴趣区域','M6 18h8M3 22h18M14 22a7 7 0 1 0 0-14h-1M9 14h2M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2ZM12 6V3H9v3'),
  tool(0,'flowcyto','流式','FlowCyto','圈门、补偿和比较细胞群','M3 3v16a2 2 0 0 0 2 2h16M7 7h.1M18 5h.1M12 11h.1M7 16h.1M17 14h.1'),
  tool(0,'cytocount','计数','CytoCount','分析血球计数板和荧光图像','M3 3h18v18H3zM3 9h18M9 3v18M3 15h18M15 3v18'),
  tool(0,'scidigitizer','取数','SciDigitizer','从论文图中提取数据点','M3 3v18h18M5 18 19 4M13 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0'),
  tool(1,'pstash','质粒','pStash','查看质粒图和测序峰图','M20 12a8 8 0 1 1-8-8M15 2l7 7-4 1-4-4z'),
  tool(1,'bondsmith','化学','BondSmith','绘制结构和反应式，处理一维核磁谱','M12 2l9 5v10l-9 5-9-5V7zM6 9v6M12 6l5 3M12 18l5-3'),
  tool(1,'molstar','结构','Mol*','查看蛋白质和核酸的三维结构','M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10'),
  tool(2,'cytoscape','网络','Cytoscape Web','查看蛋白互作和通路网络','M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M20 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0M10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0M8 7l8 2M6 8l2 8M10 17l6-6'),
  tool(3,'sigcurve','统计','SigCurve','分析数据，拟合曲线并绘图','M3 3v16a2 2 0 0 0 2 2h16M7 16c.5-2 1.5-7 4-7 2 0 2 3 4 3 2.5 0 4.5-5 5-7'),
  tool(4,'figsmith','组图','FigSmith','制作论文组图、示意图和动画','M3 3h7v10H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 17h7v4H3z'),
  tool(4,'biosketcher','示意图','BioSketcher','用开放许可图标组合生物示意图','M3 21l2-6L17 3l4 4L9 19zM14 6l4 4M5 15l4 4'),
  tool(4,'gelfigure','凝胶图','GelFigure','整理琼脂糖凝胶图','M3 3h18v18H3zM6 8h3M6 12h3M6 16h3M11 10h3M16 14h2'),
  tool(4,'blotfigure','印迹图','BlotFigure','整理 Western blot 曝光和剪膜图','M3 4h18v7H3zM3 14h18v6H3zM6 7h4M14 8h4M10 17h5'),
];
export const SHOWN = TOOLS.filter(t=>t.ready);
export const HOME_TOOLS = SHOWN.filter(t=>t.place==='home').sort((a,b)=>HOME.indexOf(a.id)-HOME.indexOf(b.id));
// Old browser tabs can keep sending links after a tool has been retired.
export function availableAction(id:string) {
  return typeof id==='string' && (!id.startsWith('open:') || SHOWN.some(t=>id==='open:'+t.id));
}

// These names are only for rejecting legacy links and commands. Never include them in the tool registry.
const review = {id:'asreview',name:'文献筛选',app:'ASReview',aliases:['文献阅读']};
export const RETIRED: readonly {id:string; name:string; app:string; instead?:string; aliases?:readonly string[]}[] = [
  {id:'plateeditor',name:'孔板',app:'PlateEditor'},
  {id:'nmrium',name:'核磁',app:'NMRium',instead:'bondsmith'},
  {id:'piximi',name:'分类',app:'Piximi'},
  {id:'ohif',name:'医学影像',app:'OHIF'},
  {id:'ketcher',name:'分子',app:'Ketcher',instead:'bondsmith'},
  {id:'phylotree',name:'进化树',app:'phylotree.js'},
  {id:'igv',name:'基因组',app:'IGV-Web'},
  {id:'kana',name:'单细胞',app:'kana'},
  {id:'morpheus',name:'热图',app:'Morpheus'},
  {id:'escher',name:'代谢',app:'Escher'},
  {id:'rawgraphs',name:'图表',app:'RAWGraphs',instead:'sigcurve'},
  {id:'graphicwalker',name:'探索',app:'Graphic Walker',instead:'sigcurve'},
  {id:'jupyterlite',name:'笔记本',app:'JupyterLite'},
  {id:'scicompose',name:'拼图',app:'SciCompose',instead:'figsmith'},
  {id:'peerreview',name:'审稿',app:'Peer Review Workbench'},
  {id:'vosviewer',name:'文献图谱',app:'VOSviewer Online'},
  review,
];
export function requestedTool(text:string) {
  const input=text.trim().replace(/[。！!]$/, '').trim().toLowerCase();
  // Other retired names like “热图” are also valid commands inside an active tool.
  if ([review.id,review.name,...review.aliases].includes(input)) return input;
  return /^(?:请\s*)?(?:帮我\s*)?(?:打开|切换?到|换到|转到|去|回到?)\s*[“"]?([^“”，。！]+?)[”"]?\s*(?:工具|页面?|那边)?$/.exec(input)?.[1].trim();
}
// Resolve explicit navigation and built-in examples from the current menu.
// Only whole requests match, so a negation or a named sample never falls
// through to an unrelated default.
export function openingAction(tool:string,text:string,actions:readonly {id:string}[]) {
  const q=text.trim().replace(/^(?:请问|请|麻烦|你能不能|你可以|你能|能不能|可以|帮我|给我)+\s*/,'')
    .replace(/(?:给我看(?:看|一下)?|看一下|看看)?(?:吗|么|吧)?[？?！!。]*$/,'').trim();
  const target=requestedTool(q);
  const page=target&&SHOWN.find(t=>t.id===target||t.name===target||t.app.toLowerCase()===target);
  const match=page?'open:'+page.id:
    /^(?:打开|载入|加载|试用|看一下|看看)(?:一下)?(?:一[个张幅])?(?:样例|示例|例子)(?:图)?$/.test(q)?
      ({pixelogy:'tool:Real sample|蛋白凝胶梯度稀释（NIH）',biosketcher:'tool:example-cell',
        scidigitizer:'tool:workbench-demo',cytocount:'tool:#loadDefaultDemoBtn',
        gelfigure:'tool:btnDemo',blotfigure:'tool:btnDemo'} as Record<string,string>)[tool]:undefined;
  return match&&actions.some(a=>a.id===match)?match:undefined;
}

export function retiredMessage(asked:string|undefined):string|undefined {
  if (!asked) return;
  const key=asked.trim().toLowerCase();
  const old=RETIRED.find(t=>t.id===key || t.name===key || t.app.toLowerCase()===key || t.aliases?.includes(key));
  if (!old) return;
  const other=SHOWN.find(t=>t.id===old.instead);
  return '“'+old.name+'”（'+old.app+'）已移除'+(other?'，可以改用“'+other.name+'”':'')+'。';
}

const HISTORY='bioplatform:recent';
export function recentTools(current:string):ToolInfo[] {
  try {
    const ids:unknown=JSON.parse(localStorage.getItem(HISTORY) ?? '[]');
    if(Array.isArray(ids)) return [...new Set(ids)].flatMap(id=>SHOWN.filter(t=>t.id===id && id!==current)).slice(0,12);
  } catch { /* Storage may be disabled. */ }
  return [];
}
export function rememberTool(id:string) {
  try { localStorage.setItem(HISTORY,JSON.stringify([id,...recentTools(id).map(t=>t.id)])); } catch { /* Private browsing */ }
}
