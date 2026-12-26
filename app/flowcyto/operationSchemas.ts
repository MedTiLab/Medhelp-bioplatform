import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

const label = z.string().min(1).max(256).regex(/\S/);
const n = z.number();
export const transform = z.discriminatedUnion('type', [
  z.strictObject({ type:z.literal('linear'), min:n.optional(), max:n.optional(), gain:n.positive().optional() }),
  z.strictObject({ type:z.literal('log10'), minDecade:n.min(-38).max(38).optional(), maxDecade:n.min(-38).max(38).optional() }),
  z.strictObject({ type:z.literal('arcsinh'), cofactor:n.positive().optional(), min:n.optional(), max:n.optional() }),
  z.strictObject({ type:z.literal('logicle'), T:n.positive().optional(), W:n.nonnegative().optional(), M:n.positive().optional(), A:n.optional() }),
]);
export const plot = z.strictObject({
  x:label.optional(), y:label.optional(), tx:transform.optional(), ty:transform.optional(),
  type:z.enum(['density','contour','zebra','dot','histogram','ridge']).optional(),
  colormap:z.enum(['viridis','turbo','plasma','magma','jet']).optional(),
});
export const select = z.strictObject({ sample:z.int().nonnegative().optional(), sampleName:label.optional(), gateId:label.optional(), gateName:label.optional() });
export const gate = z.strictObject({
  name:label, type:z.enum(['rectangle','range','polygon','ellipse','quadrant']),
  parentId:label.optional(), space:z.enum(['display','raw']).optional(), x:label.optional(), y:label.optional(),
  min:n.optional(), max:n.optional(), xMin:n.optional(), xMax:n.optional(), yMin:n.optional(), yMax:n.optional(),
  cx:n.optional(), cy:n.optional(), rx:n.positive().optional(), ry:n.positive().optional(), angleRad:n.optional(),
  vertices:z.array(z.tuple([n,n])).min(3).max(256).optional(),
});
export const compensation = z.strictObject({
  enabled:z.boolean(), channels:z.array(label).min(1).max(128).optional(),
  matrix:z.array(z.array(n).min(1).max(128)).min(1).max(128).optional(),
});
export const makeFigure = z.strictObject({
  mode:z.enum(['pair','plot','histogram']).optional(), marker:label.optional(), dark:z.boolean().optional(),
});
export const exportFigure = z.strictObject({ format:z.enum(['svg','pdf','png']), widthMm:z.literal([89,135,180]).optional() });
export const noParameters = z.strictObject({});
export const flowCommands = [
  ['flow_set_plot','修改主图。x、y 用通道原名，tx、ty 设置坐标变换和范围。',plot],
  ['flow_select','切换样本或群体。sample 从 0 开始，切换样本时默认回到 root，gateId 取门的 id，也可给出唯一名称 sampleName、gateName，由本机匹配。',select],
  ['flow_add_gate','默认在当前群体和坐标轴下加门。display 使用 0 到 1 的图上坐标，raw 使用数据值。rectangle 需要 xMin、xMax、yMin、yMax，range 需要 min、max，polygon 需要 vertices，ellipse 需要 cx、cy、rx、ry，quadrant 需要 cx、cy 并建立四个门。',gate],
  ['flow_propose_gates','用本机引擎生成自动设门建议，先查看预览。',noParameters],
  ['flow_apply_gates','应用当前预览中的所有建议，合并同 ID 的门。',noParameters],
  ['flow_compensation','开启或关闭补偿并重算工作区。开启时可同时传 channels 和溢漏矩阵 matrix，行列按相同通道顺序，主对角线为 1。',compensation],
  ['flow_make_figure','用当前群体生成组图并替换现有布局。默认双联图，marker 为直方图通道。二维面板保留等高线图和斑马图，其余用密度图。',makeFigure],
  ['flow_export_figure','导出当前组图，默认 180 mm。PNG 为 300 DPI。',exportFigure],
] as const;
export const flowMethods: ToolOperation[] = flowCommands.map(([name,description,schema]) => {
  const { $schema, ...inputSchema } = z.toJSONSchema(schema,{target:'draft-7'});
  return {name,description,inputSchema};
});
