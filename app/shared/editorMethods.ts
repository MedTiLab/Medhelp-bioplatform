import {z} from 'zod/v4';
import type {ToolOperation} from './bridge';

// The page and Pi consume the same definitions. Only the page binds callbacks.
function define<T extends z.ZodType>(description:string,schema:T,readOnly=false){
  return {description,schema,readOnly};
}
const definitions={
  bondsmith_mode:define('切换原生绘制、谱图或归属工作区。',
    z.strictObject({mode:z.enum(['draw','spectra','assign'])})),
  bondsmith_check:define('用 BondSmith WASM 检查当前绘图并读取所选分子性质。',
    z.strictObject({fields:z.array(z.enum(['formula','mass','exactMass','validation'])).min(1).max(4)}),true),
  cytocount_dilution:define('设定稀释倍数并用原生计数器重算浓度。',
    z.strictObject({factor:z.number().min(0.1).max(1000)})),
  cytocount_layer:define('按图层 id 显示或隐藏当前图像标注。',
    z.strictObject({id:z.enum(['layerDetections','layerGrid','layerClumps','layerNegative','layerExcluded']),visible:z.boolean()})),
  cytoscape_select:define('按当前网络的节点 id 或唯一节点名称选择节点。传空数组清空。可扩展到一阶邻居。',
    z.strictObject({ids:z.array(z.string().min(1)).max(1000),neighbors:z.boolean().optional()})),
  cytoscape_layout:define('应用网络布局，保留选区。',
    z.strictObject({layout:z.enum(['circle','grid','concentric'])})),
  gelfigure_setting:define('选择原生面板选项。dpiTop 为分辨率，widthPreset 为栏宽，value 是所选数字的字符串。',
    z.strictObject({field:z.enum(['dpiTop','widthPreset']),value:z.string()})),
  blotfigure_setting:define('选择原生面板选项。dpiTop 为分辨率，widthPreset 为栏宽，value 是所选数字的字符串。印迹图定量面板 qPlotStyle 可取 points 或 bars。',
    z.strictObject({field:z.enum(['dpiTop','widthPreset','qControl','qRoiRow','qPlotScope','qPlotStyle']),value:z.string()})),
  gelfigure_select:define('按编号选择泳道，从 1 开始。',
    z.strictObject({index:z.int().positive()})),
  blotfigure_select:define('按编号选择蛋白行，从 1 开始。',
    z.strictObject({index:z.int().positive()})),
  molstar_atoms:define('按单元 id 和单元内原子位置（从 1 起）选择或测量。两个原子测距离，三个按所给顺序测夹角。',
    z.strictObject({unit:z.int().optional().describe('只有一个原子单元时省略'),positions:z.array(z.int().positive()).min(1).max(300),measure:z.boolean().optional()})),
  pstash_summary:define('调用本机 pStash Copilot 概述当前文档。',
    z.strictObject({}),true),
  pstash_view:define('切换原生文档视图。可设置出版模式。',
    z.strictObject({view:z.enum(['split','map','sequence','notebook']),publication:z.boolean().optional()})),
  scidigitizer_trace:define('按候选颜色的 index 自动追踪曲线。',
    z.strictObject({index:z.int().positive()})),
  scidigitizer_resample:define('重采样当前曲线，保留工具实际生成的点。',
    z.strictObject({count:z.int().min(2).max(2000)})),
};

export type EditorMethod<T extends z.ZodType>={info:ToolOperation;schema:T};
export const editorMethods=Object.fromEntries(Object.entries(definitions).map(([name,{description,schema,readOnly}])=>{
  const {$schema,...inputSchema}=z.toJSONSchema(schema,{target:'draft-7'});
  return [name,{info:{name,description,inputSchema,readOnly},schema}];
})) as {[K in keyof typeof definitions]:EditorMethod<typeof definitions[K]['schema']>};
