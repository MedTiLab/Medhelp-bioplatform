// Static command titles only. No current sample names, values, notes or page text go to remote APIs.
import {SHOWN} from '../shared/tools.ts';
const figure = {
  '打开文件':'tool:fileInput', '打开示例':'tool:btnDemo', '使用说明':'tool:btnHelp', '关闭使用说明':'tool:btnHelpClose',
  '历史项目':'tool:btnHistory', '导出 TIFF':'tool:btnTIFF', '导出 PPTX':'tool:btnPPTX', '导出处理日志':'tool:btnLog'
};
const terms = {
  pixelogy: {
    '打开示例':'option:sample', '打开文件':'tool:⌘ O|打开图像', '操作指南':'tool:⌘ /|操作指南',
    '送到组图':'tool:send-figsmith', '送到凝胶图':'tool:send-gelfigure', '送到印迹图':'tool:send-blotfigure',
    '送到流式':'tool:send-flowcyto', '送到统计':'tool:send-sigcurve', '放大':'tool:zoom-in', '缩小':'tool:zoom-out',
    '矩形选区':'tool:R|矩形', '切换过曝标记':'tool:toggle-hilo'
  },
  flowcyto: {
    '快速指南和快捷键':'tool:操作|快速指南和快捷键', '自动设门':'tool:操作|自动设门',
    '打开文件':'tool:操作|新建工作区 / 打开 FCS 文件', '送到统计':'tool:send-sigcurve',
    '打开细胞周期示例':'tool:demo:cycle', '打开光谱流式示例':'tool:demo:spectral',
    '打开 PBMC 示例':'tool:demo:pbmc', '交换 X 和 Y 轴':'tool:操作|交换 X 和 Y 轴', '隐藏侧栏':'tool:操作|隐藏侧栏',
    '转到补偿':'tool:转到|转到 补偿', '转到画布':'tool:转到|转到 画布', '转到排版':'tool:转到|转到 排版',
    '转到统计和检测':'tool:转到|转到 统计和检测', '排除质控标记':'option:out', '保留质控标记':'option:in'
  },
  cytocount: {
    '试用明场示例':'tool:#loadDefaultDemoBtn', '试用荧光示例':'tool:#loadFluorDemoBtn', '试用细胞团':'tool:#loadClumpDemoBtn',
    '打开文件':'tool:#fileInput', '切换到明场':'tool:[data-mode-set=brightfield]', '切换到荧光':'tool:[data-mode-set=fluorescence]',
    '重新计数':'tool:#reanalyzeBtn', '放大':'tool:#zoomInBtn', '缩小':'tool:#zoomOutBtn', '适应窗口':'tool:#zoomFitBtn',
    '发送细胞列表到统计':'tool:send-cells', '导出汇总 CSV':'tool:[data-export=summary]', '导出细胞列表 CSV':'tool:[data-export=detections]',
    '导出 PNG':'tool:[data-export=png]', '历史':'tool:#historyBtn'
  },
  scidigitizer: {
    '打开示例':'tool:workbench-demo', '重新追踪':'tool:trace-curve', '自动建议绘图区':'tool:auto-plot',
    '手动框选绘图区':'tool:select-plot', '选择目标曲线':'tool:pick-seed', '添加引导点':'tool:add-guide',
    '上一页':'tool:previous', '下一页':'tool:next', '开始标定':'tool:start-calibration', '扫描图例':'tool:suggest-exclusions'
  },
  sigcurve: {
    '导入数据':'tool:tool-import', '取消导入':'tool:cancel-import', '打开文件':'tool:tool-import', '导入仪器文件':'tool:tool-import-instrument',
    '新建数据表':'tool:tool-new-table', '送到组图':'tool:tool-send-figsmith', '快速指南':'tool:tool-help-guide',
    '切换到数据表':'tool:view-data', '切换到分析结果':'tool:view-analyze', '切换到作图':'tool:view-plot',
    '打开全部分析':'tool:open-analyze-dialog', '自动分析':'tool:run-auto-analyze', '描述性统计':'tool:descriptive',
    '单因素方差分析':'tool:run-one-way-anova','嵌套方差分析':'tool:run-nested-anova','Welch t 检验':'tool:run-welch-t',
    '四参数拟合':'tool:run-4pl', '生存分析':'tool:run-survival','ROC 曲线':'tool:run-roc',
    '换成小提琴图':'tool:style-violin','换成箱线图':'tool:style-box-points','换成柱形图':'tool:style-bar-points',
    '误差线改成 SEM':'tool:error-sem','导出 R 或 Python 代码':'tool:tool-code','复制方法学段落':'tool:tool-methods',
    '核对计算':'tool:tool-verify','审稿检查':'panel:reviewer'
  },
  pstash: {
    '打开命令面板':'tool:commands', '查找':'tool:find', '查看快捷键':'tool:shortcuts', '切换入门导览':'tool:quick-start',
    '切换到图谱视图':'tool:view-map','切换到序列视图':'tool:view-sequence','切换到分栏视图':'tool:view-split'
  },
  bondsmith: {
    '打开命令面板':'tool:ui.command_palette', '打开示例':'tool:ui.examples_gallery','送到组图':'tool:export.open_figsmith',
    '切换到绘图':'tool:mode.draw', '切换到谱图':'tool:mode.spectra', '切换到归属':'tool:mode.assign_si',
    '打开手册':'tool:ui.guide_book', '打开文件':'tool:study.open', '导出选项':'tool:ui.export_options',
    '放大':'tool:view.zoom_in', '缩小':'tool:view.zoom_out', '适应窗口':'tool:view.zoom_fit',
    '打开三维构象查看器':'tool:chem.conformer_3d','切换检查器':'tool:ui.toggle_inspector','切换项目树':'tool:ui.toggle_study_tree'
  },
  figsmith: {
    '新建组图':'tool:new-plate', '新建示意图':'tool:new-pathway','新建流程图':'tool:new-workflow', '打开素材库':'tool:open-library',
    '导入 SVG':'tool:import-svg','打开文件':'tool:open','打开命令面板':'tool:palette','显示网格':'tool:show-grid',
    '隐藏网格':'tool:hide-grid','切换标尺':'tool:toggle-rulers', '添加矩形':'tool:add-rect', '添加椭圆':'tool:add-ellipse',
    '添加比例尺':'tool:add-scalebar', '投稿检查':'tool:preflight','适应窗口':'tool:fit','打开导出面板':'tool:export-hub'
  },
  gelfigure: figure,
  blotfigure: {...figure,'打开定量工作台':'tool:btnQuantOpen'},
  molstar: {
    '打开文件':'tool:open', '重置视角':'tool:reset', '帮助':'tool:help', '光照':'tool:lighting',
    '截图与状态快照':'tool:snapshot','显示或隐藏控制面板':'tool:controls','查看状态树':'tool:tree'
  },
  cytoscape: {
    '打开数据菜单':'tool:toolbar-data-menu-menu-button', '打开布局菜单':'tool:toolbar-layout-menu-menu-button',
    '查看导览':'tool:empty-workspace-take-tour','跳过导览':'tool:onboarding-welcome-skip','打开文件':'tool:open',
    '适应屏幕':'tool:fit-button','导出网络图像':'tool:image','导出表格':'tool:table','节点表':'tool:table-browser-nodes-tab',
    '边表':'tool:table-browser-edges-tab','网络表':'tool:table-browser-network-tab','切换到样式':'tool:network-browser-panel-style-tab'
  },
  biosketcher: {
    '查看署名':'tool:5', '模板':'tool:6', '图标库':'tool:7', '形状':'tool:8', '线条':'tool:9', '文字':'tool:10',
    '适应窗口':'tool:12','实际大小':'tool:13','放大':'tool:14','缩小':'tool:15','投稿检查':'tool:17',
    '查看快捷键':'tool:18','全局样式':'tool:19','查看版本':'tool:20','导出':'tool:3'
  },
};


const general = {
  'host:undo':'撤销','host:home':'返回首页','host:theme':'切换主题','host:light':'浅色模式','host:dark':'深色模式',
  ...Object.fromEntries(SHOWN.map(t=>['open:'+t.id,'打开'+t.name]))
};
export function publicMenu(tool,actions,aliases=new Map()){
  const labels={...general,...catalog[tool]};
  for(const {id} of actions){
    if(tool==='flowcyto'&&/^tool:stats-channel-\d{1,4}$/.test(id))
      labels[id]='将统计表的测量通道切换到第 '+id.split('-').at(-1)+' 个通道';
    const index=/^tool:(select-object|row|exclude|trace-color)-(\d{1,4})$/.exec(id);
    if(index&&({figsmith:'select-object',blotfigure:'row',pixelogy:'exclude',scidigitizer:'trace-color'})[tool]===index[1])
      labels[id]=({figsmith:'选中对象',blotfigure:'选中蛋白行',pixelogy:'切换泳道排除状态',scidigitizer:'追踪候选颜色'})[tool]+' · '+index[2];
    const match=/^tool:(profile|reference|lane)-(\d{1,4})$/.exec(id);
    if(match&&((tool==='pixelogy'&&match[1]!=='lane')||(tool==='gelfigure'&&match[1]==='lane'))){
      labels[id]=({profile:'绘制强度曲线',reference:'设为参照并重算倍数',lane:'选中泳道'})[match[1]]+' · 第 '+match[2]+' 条泳道';
    }
  }
  // Only ordinals leave this process. Bind these aliases to this one
  // snapshot. The editor still checks the original revision before use.
  const counts=new Map(),menu=[];
  const groups=[
    ['gate:','gate','查看第几个门'],['群体|门 · ','population','选择第几个群体'],
    ['样本|样本 · ','sample','选择第几个样本'],['操作|进入子群 · ','enter','进入当前选中的子群']
  ];
  for(const {id} of actions){
    if(Object.hasOwn(labels,id))menu.push({id,label:labels[id]});
    else if(tool==='flowcyto'){
      const group=groups.find(([prefix])=>id.startsWith('tool:'+prefix));
      if(!group)continue;
      const [,kind,label]=group,index=(counts.get(kind)??0)+1;
      counts.set(kind,index);
      const alias='ordinal:'+kind+'-'+index;
      aliases.set(alias,id);
      menu.push({id:alias,label:label.replace('几个',' '+index+' 个')});
    }
  }
  return menu;
}

// Static descriptions double as a privacy boundary. Never copy a live
// command title into a remote request, even when its id looks familiar.
const workflows = {
  sigcurve:{
    'fixture-dose-response-4pl':'打开 4PL 剂量反应示例工作区','create-plot':'用当前表新建图',
    'plot-svg':'导出当前图 SVG','plot-pdf':'导出当前图 PDF','plot-png300':'导出当前图 PNG 300 DPI','plot-png600':'导出当前图 PNG 600 DPI',
    'workspace-sigcurve':'导出可编辑的 SigCurve 工作区','workspace-xlsx':'导出全部表格为 Excel'
  },
  flowcyto:{'population-stats':'计算各门的事件数、比例和通道统计','populations-csv':'导出群体统计 CSV',
    'plot-pair':'生成当前群体的密度图和直方图双联图','figure-svg':'导出流式组图为 SVG'},
  pixelogy:{'Real sample|蛋白凝胶梯度稀释（NIH）':'打开蛋白凝胶梯度稀释 NIH 示例',quantify:'测量选区像素强度，显示定量图',
    'quantification-csv':'导出所有泳道的条带定量 CSV','annotated-png':'导出含比例尺和选区的 PNG'},
  figsmith:{'table-bar_sd':'导入表格绘制均值和标准差柱状图','table-heatmap':'导入表格绘制热图',
    'table-line_dose':'导入表格绘制剂量反应曲线','table-scatter_volcano':'导入表格绘制散点图或火山图',
    'preset-science-2col':'排为 Science 双栏','audit-figure':'检查组图并汇总投稿问题','export-svg':'导出可编辑 SVG',
    'export-pdf':'导出 PDF','export-png':'导出 PNG'},
  cytocount:{'dilution-5':'稀释倍数设为 5 倍并重算浓度','count-small_cells':'按小细胞预设重新计数',
    '[data-tab=params]':'打开计数参数','send-summary':'发送计数汇总 CSV 到统计'},
  scidigitizer:{'trace-color-1':'自动追踪第 1 条候选曲线','resample-200':'将当前曲线重采样为 200 点',
    'save-series':'保存当前曲线','export-project':'保存取数项目','export-overlay':'导出叠加图 PNG',
    'open-file':'打开文件','full-page':'将 PDF 整页作为新子图提取矢量数据','select-recommended':'选中推荐曲线',csv:'导出 CSV',svg:'导出 SVG'},
  pstash:{import:'导入本机 FASTA 或 GenBank 文件',composition:'统计碱基组成和 GC 含量','publish-map':'绘制带比例尺的出版图谱',
    'export-svg':'导出图谱 SVG','export-pdf':'导出图谱 PDF','export-gb':'导出 GenBank','export-fasta':'导出 FASTA',settings:'工作台设置'},
  bondsmith:{'study.new_compound':'新建空白化合物','structure.import':'追加本机 MOL 结构文件到画布',
    'structure.properties':'计算分子性质并检查结构','structure.svg':'导出当前结构 SVG','structure.png':'导出当前结构 PNG','structure.pdf':'导出当前结构 PDF'},
  biosketcher:{'example-cell':'打开细胞结构样例',csv:'从 CSV 创建插图','load-csv':'选择本地 CSV','build-csv':'根据 CSV 生成插图',
    'close-dialog':'关闭当前弹窗','export-svg':'导出 SVG','2':'保存项目','0':'打开文件','1':'导入图片'},
  gelfigure:{btnRedetectCrop:'框内重新识别泳道和 Marker','laneNumbers-on':'显示泳道编号',btnSVG:'导出 SVG'},
  blotfigure:{tourOk:'结束界面导览',galleryDone:'确认当前图片分组并识别膜条',next2:'确认当前膜条并继续下一步',
    'quant-sum':'定量改为各道总和',qPlotShow:'绘制定量图',qCsv:'导出定量结果 CSV',qPlotSVG:'导出定量图 SVG',btnSVG:'导出 SVG'},
  molstar:{'apply-file':'应用所选结构文件','atomic-detail':'应用原子细节预设','select-2':'选择前 2 个原子',
    'select-3':'选择前 3 个原子','measure-distance':'测量选中原子的距离','measure-angle':'测量所选三原子的夹角',
    deselect:'取消原子选择',png:'导出 PNG'},
  cytoscape:{'import-network':'导入本机网络文件','degree-hubs':'分析节点度数并选中枢纽节点','expand-neighbors':'扩展选择到一阶邻居',
    'clear-selection':'取消选择','layout-circle':'改为圆形布局','export-png':'导出网络图 PNG','export-svg':'导出网络图 SVG'},
};
for(const [tool,map] of Object.entries(workflows)){
  for(const [id,label] of Object.entries(map))terms[tool]={...terms[tool],[label]:'tool:'+id};
}

const catalog=Object.fromEntries(Object.entries(terms).map(([tool,items])=>
  [tool,Object.fromEntries(Object.entries(items).map(([name,id])=>[id,name]))]));

// Additional commands from the native palettes. Only literals from the
// packaged tools, never workspace field values or the current UI labels.
Object.assign(catalog.sigcurve,{'option:out':'排除当前提示的观测','option:in':'将当前提示的观测算进去','option:keep':'先不修改'});
const fixed={
  figsmith:{
    'artboard-center-x':'在画板上水平居中','artboard-center-y':'在画板上垂直居中',
    'go-home':'组图起始页','generate-plate':'生成组图',save:'保存项目','save-as':'另存项目',
    'export-eps':'导出 EPS','export-pptx':'导出 PPTX','export-png600':'导出 PNG 600 DPI',
    'export-motion-video':'导出动画视频','toggle-motion-dock':'切换动画面板',credits:'署名',legend:'图例',
    'copy-standard':'复制图形','copy-svg':'复制 SVG','copy-png':'复制 PNG',duplicate:'复制选中对象',
    'select-all':'全选',ungroup:'取消编组',group:'编组','bring-forward':'上移一层','send-backward':'下移一层',
    'bring-front':'置顶','send-back':'置底','align-left':'左对齐','align-cx':'水平居中对齐','align-right':'右对齐',
    'align-top':'顶对齐','align-cy':'垂直居中对齐','align-bottom':'底对齐',actual:'原始大小','zoom-in':'放大','zoom-out':'缩小',
    'artboard-dark':'深色背景','artboard-white':'白色背景','toggle-grid':'切换网格','toggle-snap':'切换吸附',
    'proof-off':'关闭校样','proof-protan':'红色盲校样','proof-deutan':'绿色盲校样','proof-tritan':'蓝色盲校样',
    'proof-gray':'灰度校样','proof-cmyk':'CMYK 校样',sidebar:'切换侧栏',shortcuts:'快捷键','find-icon':'查找图标',
    't-select':'切换选择工具','t-direct-select':'直接选择工具','t-hand':'抓手工具','t-pen':'钢笔工具','t-pencil':'铅笔工具',
    't-eyedropper':'吸管','t-text':'文字工具','t-connector':'连线工具','t-connector-c':'连接线工具 C',
    't-membrane':'膜工具','t-dna':'DNA 工具','t-frame':'面板工具','t-polygon':'多边形工具','t-star':'星形工具',
    't-bracket':'括号工具','t-callout':'标注工具','flip-h':'水平翻转','flip-v':'垂直翻转','rotate-cw':'顺时针旋转',
    'rotate-ccw':'逆时针旋转','convert-to-path':'转换为路径','break-apart':'拆分','break-apart-flatten':'拆分并展平',
    'add-line':'加一条直线','add-plate':'添加孔板','add-membrane':'添加膜','add-dna':'添加 DNA 图形',
    'add-tube':'添加试管','add-flask':'添加烧瓶','add-connector':'在选中对象间添加连接线','link-image':'链接图像',
    'zero-only':'切换仅看 CC0 素材','mode-pathway':'示意图工作区','mode-plate':'组图工作区','mode-workflow':'流程图工作区',
  },
  sigcurve:{
    'view-split':'分栏视图','view-compose':'组图视图','style-points-sd':'散点加标准差','style-superplot':'SuperPlot',
    'style-km':'生存曲线','clone-family':'复制数据表及相关分析和图','export-repro-zip':'导出复现包 ZIP',
    'export-pzfx':'导出 PZFX','export-prism':'导出 Prism','tool-quick-start':'快速入门',
    'tool-critique-figure':'检查图形','tool-audit-log':'审计日志',
  },
  bondsmith:{
    'view.print_preview_lock':'打印预览锁定','study.save':'保存项目','study.save_as':'另存项目','history.redo':'重做',
    'view.zoom_100':'缩放到 100%','view.toggle_warnings':'切换警告','view.zoom_selection':'缩放到选区',
    'draw.select_molecule_or_marquee':'选择分子或框选','draw.toggle_lasso':'套索选择','tool.bond':'选择化学键工具',
    'tool.chain':'选择链工具','tool.text':'文字工具','tool.solid_wedge':'实楔键工具','tool.hashed_wedge':'虚楔键工具',
    'tool.benzene':'苯环工具','tool.cyclohexane':'环己烷工具','tool.eraser':'橡皮擦工具','tool.reaction_arrows':'反应箭头工具',
    'tool.symbols':'符号工具','tool.brackets':'括号工具','draw.duplicate':'复制选区','draw.select_all':'全选',
    'draw.escape':'退出当前绘图操作','structure.flip_horizontal':'水平翻转','structure.flip_vertical':'垂直翻转',
    'ui.quick_insert':'快速插入','ui.export_chemical_formats':'导出化学格式',
  },
  // These open the upstream panels. Neither command changes a setting.
  pixelogy:{'detect-lanes':'检测泳道','|隐私保护':'仅打开隐私保护面板','|AI 连接':'仅打开 AI 连接设置面板'},
  flowcyto:{'demo:cytof':'打开 CyTOF 示例','demo:beads':'打开微球示例'},
  molstar:{send:'送到组图',settings:'设置',state:'状态'},
  cytocount:{'[data-tab=results]':'计数结果','[data-tab=seeding]':'接种计算','[data-export=pdf]':'导出 PDF',
    'count-standard_10x':'标准计数预设','count-full_3x3':'全部 3×3','count-center_5x5':'中央 5×5',
    'count-large_cells':'大细胞预设','count-countess_3':'Countess 3 预设'},
  scidigitizer:{'zoom-fit':'适应窗口','review-next':'复核下一项'},
  cytoscape:{'layout-grid':'网格布局','layout-concentric':'同心圆布局','apply-layout-button':'应用布局',
    'network-browser-panel-workspace-tab':'工作区','network-browser-panel-filter-tab':'筛选','network-browser-panel-annotations-tab':'注释'},
  gelfigure:{btnDeskew:'校正倾斜',btnAutoLanes:'自动识别泳道',btnUncropped:'查看未裁剪原图'},
  blotfigure:{next3:'进入下一步'},
  biosketcher:{4:'重做',11:'上传的图片',16:'打开命令面板',selectAll:'全选','export-png':'导出 PNG','export-pdf':'导出 PDF'},
  pstash:{guide:'打开指南','view-notebook':'切换到笔记本视图'},
};
for(const [id,label] of Object.entries({edit:'编辑',select:'选择',analysis:'分析',tools:'工具',apps:'应用',help:'帮助'}))
  fixed.cytoscape['toolbar-'+id+'-menu-menu-button']='打开'+label+'菜单';
for(const name of ['blotfigure','gelfigure']){
  Object.assign(fixed[name],{figsmith:'送到组图',btnPNG:'导出 PNG',btnSaveProj:'保存项目'});
  for(const dpi of [300,600,1200])fixed[name]['dpiTop-'+dpi]='导出分辨率 '+dpi+' DPI';
  for(const width of [85,120,180])fixed[name]['widthPreset-'+width]='栏宽 '+width+' mm';
}
for(const [tool,options] of Object.entries({
  blotfigure:{laneNumbers:'泳道编号',border:'边框'},gelfigure:{laneNumbers:'泳道编号',frame:'边框'},
  cytocount:{layerGrid:'网格',layerDetections:'识别标记',layerClumps:'细胞团',layerNegative:'阴性标记',
    layerExcluded:'排除标记',splitClumpsToggle:'拆分细胞团',gridSuppressToggle:'抑制网格'}
}))for(const [id,label] of Object.entries(options)){
  fixed[tool][id+'-on']='开启'+label;
  fixed[tool][id+'-off']='关闭'+label;
}
for(const n of [1,2,5,10])fixed.cytocount['dilution-'+n]='稀释倍数 '+n;
for(const n of [100,200,500,1000])fixed.scidigitizer['resample-'+n]='重采样为 '+n+' 点';
for(const id of [
  'theme-editorial','theme-classic','theme-nature-pastel',
  'theme-cell-vibrant','theme-okabe-ito','theme-monochrome',
  'theme-dark-presentation','theme-original','preset-nature-1col',
  'preset-nature-2col','preset-science-1col','preset-science-compact-1col',
  'preset-science-3col','preset-cell-1col','preset-cell-2col',
  'preset-cell-graphical-abstract','preset-elsevier-graphical-abstract','preset-pnas',
  'preset-elife','preset-plos-pace','preset-nih-r01',
  'preset-biorxiv','preset-poster-48x36','showcase-cart-synapse',
  'showcase-drug-mechanism','showcase-mouse-biodistribution','showcase-intracellular-signaling',
  'showcase-viral-innate','showcase-assay-dose-response',
])fixed.figsmith[id]=id.replace(/^preset-/,'版式 ').replace(/^theme-/,'主题 ').replace(/^(fixture|showcase)-/,'示例 ');
for(const id of [
  'preset-nature-1col','preset-nature-2col','preset-cell-2col',
  'preset-science-1col','fixture-pharma-michaelis-menten','fixture-pharma-receptor-binding',
  'fixture-pharma-pk-clearance','fixture-pharma-elisa-5pl','fixture-nested-superplot',
  'fixture-two-way-rm-missing','fixture-kaplan-meier-survival','fixture-roc-diagnostic',
  'fixture-pharma-contingency-or','fixture-pharma-before-after','fixture-showcase-multipanel',
  'fixture-qpcr-quantstudio','fixture-flowcyto-pzfx','fixture-multivar-pca-corr',
])fixed.sigcurve[id]=id.replace(/^preset-/,'版式 ').replace(/^theme-/,'主题 ').replace(/^(fixture|showcase)-/,'示例 ');
for(const id of [
  'Assay · RUO|RNAscope / FISH · 荧光与 3D',
  'Assay · RUO|H-DAB 与颜色分离 · 组织与病理',
  'Assay · RUO|IHC 评分 · 组织与病理',
  'Assay · RUO|5 种明场染色 · 组织与病理',
  'Assay · RUO|体视学网格 · 组织与病理',
  'Assay · RUO|Kirby–Bauer 纸片法 · 微生物与孔板',
  'Assay · RUO|IVIS 光子通量 · 临床前 3D 与图片检查',
  'Assay · RUO|Micro-CT 与肿瘤 · 临床前 3D 与图片检查',
  'Studio Mode|类型 1 · 印迹与凝胶','Studio Mode|类型 2 · 荧光与 3D','Studio Mode|类型 3 · 空间免疫荧光与 AI',
  'Studio Mode|类型 4 · 组织与病理','Studio Mode|类型 5 · 微生物与孔板','Studio Mode|类型 6 · 活细胞、动力学与行为',
  'Studio Mode|类型 7 · 形态、电镜与生物工程','Studio Mode|类型 8 · 临床前 3D 与图片检查','Assay|Western / 凝胶 · 印迹与凝胶',
  'Assay|EMSA（Kd → SigCurve） · 印迹与凝胶','Assay|2D-PAGE / DIGE · 印迹与凝胶','Assay|细胞因子芯片 · 印迹与凝胶',
  'Assay|TLC 板（Rf） · 印迹与凝胶','Assay|共定位与 Z 层叠 · 荧光与 3D','Assay|RL 反卷积 · 荧光与 3D',
  'Assay|3D 对象（MorphoLibJ） · 荧光与 3D','Assay|FRAP（Mf, t½） · 荧光与 3D','Assay|FLIM Phasor / 衰减 · 荧光与 3D',
  'Assay|SMLM DBSCAN 与 FRC · 荧光与 3D','Assay|门树与 Ripley · 空间免疫荧光与 AI','Assay|画笔像素分类 · 空间免疫荧光与 AI',
  'Assay|本机 ONNX 模型 · 空间免疫荧光与 AI','Assay|集落与划痕 · 微生物与孔板','Assay|病毒空斑 / FFU · 微生物与孔板',
  'Assay|蓝白斑与 GFP · 微生物与孔板','Assay|ELISPOT / FluoroSpot · 微生物与孔板','Assay|血球计数板 · 微生物与孔板',
  'Assay|Transwell 侵袭 · 微生物与孔板','Assay|类器官核–壳 · 微生物与孔板','Assay|ΔF/F0 与 FRET · 活细胞、动力学与行为',
  'Assay|细胞跟踪（LAP） · 活细胞、动力学与行为','Assay|Miniscope CNMF-lite · 活细胞、动力学与行为','Assay|搏动与收缩 · 活细胞、动力学与行为',
  'Assay|场地行为 · 活细胞、动力学与行为','Assay|精子活力 CASA · 活细胞、动力学与行为','Assay|骨架与 Sholl · 形态、电镜与生物工程',
  'Assay|细胞周期 · 形态、电镜与生物工程','Assay|HCS 孔板质控 · 形态、电镜与生物工程','Assay|Frangi 管状增强 · 形态、电镜与生物工程',
  'Assay|树突棘 · 形态、电镜与生物工程','Assay|彗星实验 · 形态、电镜与生物工程','Assay|TEM / SEM 分析 · 形态、电镜与生物工程',
  'Assay|植物根 / 叶 · 形态、电镜与生物工程','Assay|液滴与接触角 · 形态、电镜与生物工程','Assay|稿件图片检查 · 临床前 3D 与图片检查',
  'Real sample|BPAE 荧光细胞（NIH）','Real sample|U2OS 细胞核 Hoechst（BBBC039）','Real sample|结肠腺体 H-DAB（CMMI）',
  'Real sample|克隆形成皿（NIH）','Phantom|Western blot 梯度稀释','Phantom|DNA 酶切凝胶',
  'Phantom|共聚焦 4 通道 3D 层叠','Phantom|12 色空间组织','Phantom|集落与划痕',
  'Phantom|组织切片','|批量处理文件夹','|浅色界面',
  '⇧ K|画灰度曲线','L|直线','O|椭圆',
  'H|移动画面','V|选择','⌘ 0|显示整张图',
  '⇧ Z|显示与通道',',|上一层','.|下一层',
  '⌘ ⇧ Z|重做','|审稿检查','|拼图与投稿',
  '|流程 · Python / IJM',
])fixed.pixelogy[id]=(id.startsWith('Real sample|')||id.startsWith('Phantom|')?'示例 · ':'')+id.split('|')[1];
for(const id of [
  '转到|转到 降维','操作|保存工作区（.flowcyto.json）','操作|工作区另存为…（.flowcyto.json）',
  '操作|导入 / 迁移','操作|开关专注模式','操作|把门套用到全组',
  '操作|自定义样本显示名称…','字体|字体 · SF Pro','字体|字体 · IBM Plex',
  '字体|字体 · Source Sans','字体|字体 · Helvetica','模板|模板 · Human PBMC 10-Color Immunophenotyping',
  '模板|模板 · CyTOF Helios PBMC Lineage Panel','模板|模板 · Cell Cycle DNA Content (PI / DAPI)','模板|模板 · Spectral 12-Color T/B/NK/Myeloid Panel',
  '模板|模板 · CFSE / CellTrace Proliferation Tracking','模板|模板 · Multiplex Cytokine Bead Assay (LEGENDplex / CBA)',
]){
  fixed.flowcyto[id]=id.split('|')[1];
  if(id.startsWith('字体|'))fixed.flowcyto[id+' ✓']=fixed.flowcyto[id]+'（当前）';
}
for(const [tool,map] of Object.entries(fixed)){
  for(const [id,name] of Object.entries(map))catalog[tool]['tool:'+id]=name;
}
