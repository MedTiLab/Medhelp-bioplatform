import {z} from 'zod/v4';

const mm = z.number().min(-10000).max(10000);
const extent = z.number().positive().max(3000);
const color = z.string().min(1).max(40);
const ref = z.string().min(1).max(160);
const side = z.enum(['left','right','top','bottom']);
const look = {
  x: mm.optional(), y: mm.optional(), w: extent.optional(), h: z.number().min(0).max(3000).optional(),
  rotate: z.number().optional(), opacity: z.number().min(0).max(1).optional(), name: z.string().max(120).optional(),
  text: z.string().max(4000).optional().describe('文字可换行，写在图形上时自动居中'), size: z.number().min(3).max(200).optional().describe('字号 pt'),
  bold: z.boolean().optional(), italic: z.boolean().optional(), align: z.enum(['left','center','right']).optional().describe('相对 x 对齐'),
  color: color.optional().describe('文字颜色'), fill: color.optional().describe('填充色 #RRGGBB、none 或 slot1 至 slot6'), stroke: color.optional(),
  strokeWidth: z.number().min(0).max(40).optional().describe('线宽 pt'), dash: z.enum(['solid','dashed','dotted']).optional(),
  corner: z.number().min(0).max(3000).optional(), sides: z.int().min(3).max(24).optional(),
};
const page = {
  title: z.string().max(120).optional(), preset: z.string().min(1).max(40).optional().describe('版式，例如 nature-2col'),
  width: extent.optional(), height: extent.optional(),
};
const edge={
  from: ref.optional().describe('箭头起点对象的 key、id、@text:文字 或 @name:名称'), to: ref.optional().describe('箭头终点对象的 key、id、@text:文字 或 @name:名称'),
  fromSide: side.optional(), toSide: side.optional(),
  kind: z.enum(['activation','inhibition','catalysis','transport','binding','bidirectional','stimulation','modulation','necessary_stimulation']).optional(),
  route: z.enum(['straight','orthogonal','curve']).optional(), label: z.string().max(120).optional(), bend: mm.optional(),
};
const drawing = z.strictObject({
  new: z.strictObject(page).optional().describe('新建画板，不传则编辑当前图'),
  page: z.strictObject({...page,background:z.enum(['white','dark']).optional()}).optional(),
  add: z.array(z.strictObject({
    type: z.enum(['panel','text','rect','ellipse','line','polygon','star','bracket','callout','path','arrow','icon','membrane','dna','plate','tube','flask','beaker','syringe','dish']),
    key: ref.optional().describe('唯一引用名，无 name 时也用于日后定位'), in: ref.optional().describe('面板的 key 或 id'),
    letter: z.string().min(1).max(3).optional(), icon: z.string().min(1).max(200).optional().describe('figure_icons 查到的图标编号'),
    query:z.string().trim().min(1).max(120).optional().describe('图标英文关键词。本机匹配并放入素材，不同时填 icon'),
    ...edge,
    points: z.array(z.tuple([mm,mm])).min(2).max(2000).optional().describe('路径点，相对 x、y'), closed: z.boolean().optional(),
    arrowStart: z.boolean().optional(), arrowEnd: z.boolean().optional(), wells: z.int().optional(), level: z.number().min(0).max(1).optional(),
    ...look,
  })).max(400).optional(),
  change: z.array(z.strictObject({id:z.string().min(1).max(160).describe("原生对象编号，或 @selected、@title、@text:完整文字、@name:名称、@connector（唯一连线）"),
    dx:mm.optional(),dy:mm.optional(),...look,...edge})).max(400).optional().describe('只写需要更改的属性'),
  remove: z.array(ref).max(400).optional().describe('待删除的对象编号'),
});
export type Drawing = z.infer<typeof drawing>;
const table = z.strictObject({
  table: z.string().min(3).max(3000000).describe('CSV 或制表符分隔的数据，第一行为列名'), name: z.string().max(120).optional(),
  chart: z.enum(['bar','line','scatter','heatmap']).optional(), x: mm.optional(), y: mm.optional(), w: extent.optional(),
});

// Fixed schemas shared by the native handlers and Pi. They include no
// workspace state, current labels, paths, or server-supplied descriptions.
export const figureCommands = {
  read: {name:'figure_read',description:'读取当前画板、选择、文字、对象编号和位置。可关闭图片。',schema:z.strictObject({picture:z.boolean().optional()}),readOnly:true},
  icons: {name:'figure_icons',description:'用英文搜索组图内置图标，返回编号、名称、许可、宽高比和预览。',schema:z.strictObject({query:z.string().trim().min(1).max(120),limit:z.int().min(1).max(40).optional()}),readOnly:true},
  draw: {name:'figure_draw',description:'新建或编辑组图，一次可画整张图并返回预览、对象编号和排版问题。单位毫米，原点在左上角，放进面板的对象相对面板定位。',schema:drawing},
  plot: {name:'figure_plot_table',description:'将表格画为可编辑的图表，可设置位置和宽度，单位毫米。',schema:table},
  export: {name:'figure_export',description:'按组图原有方式导出 SVG 或 300 DPI PNG。',schema:z.strictObject({format:z.enum(['svg','png'])})},
};
