import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

const index=z.int().positive();
const coord=z.int().nonnegative();
const label=z.string().min(1).max(128).regex(/\S/);
export const channel=z.strictObject({channel:index,display:z.enum(['show','hide','solo','all']).optional()});
export const contrast=z.strictObject({
  channel:index.optional(), preset:z.enum(['auto','full','reset']).optional(),
  min:z.number().optional(), max:z.number().optional(), gamma:z.number().min(0.2).max(3).optional(),
  lut:z.enum(['grays', 'grays-inverted', 'cyan', 'magenta', 'yellow', 'viridis', 'magma', 'inferno', 'fire', 'red', 'green', 'blue']).optional(),
});
export const stack=z.strictObject({
  layer:index.optional(), frame:index.optional(), projection:z.enum(['Slice','MIP','Sum','Mean','StdDev']).optional(),
});
export const region=z.strictObject({
  kind:z.enum(['Rectangle','Oval','Line']),x:coord,y:coord,width:z.int(),height:z.int(),name:label.optional(),
});
export const wand=z.strictObject({x:coord,y:coord,tolerance:z.number().min(0.5).max(100).optional(),name:label.optional()});
export const select=z.strictObject({
  roi:index,name:label.optional(),focus:z.boolean().optional(),visible:z.boolean().optional(),background:z.boolean().optional(),
});
export const remove=z.strictObject({roi:index});
export const quantify=z.strictObject({roi:index.optional(),channel:index.optional(),whole:z.boolean().optional()});
export const zoom=z.strictObject({
  mode:z.enum(['in','out','fit','native','roi','percent']),roi:index.optional(),percent:z.number().min(0.5).max(12800).optional(),
});
export const drawing=z.strictObject({tool:z.enum(['Select','Pan','Rectangle','Oval','Line','Polygon','Freehand','Wand','Lane','Band'])});
export const output=z.strictObject({format:z.enum(['csv','png'])});
const catalogue=[
  ['image_channel','切换测量通道（从 1 开始）。display 可显示、隐藏、单独显示该通道或显示全部通道。',channel],
  ['image_contrast','调整显示，不改数据。channel 从 1 开始，默认当前通道。可设 min、max、gamma 和 lut。自动、全范围或重置预设与手填上下限不能同时用。',contrast],
  ['image_stack','切换层、帧或投影。层和帧从 1 开始。定量仍用单层。',stack],
  ['image_roi','新建并测量选区。左上角为 (0,0)，单位为像素。直线用 width、height 表示终点相对起点的偏移。',region],
  ['image_wand','在当前显示层和通道上用魔棒提取连通选区，坐标从 0 开始。tolerance 为容差百分比。',wand],
  ['image_select_roi','选中已有选区（从 1 开始）。可改名、设置显示或背景标记，或用 focus 聚焦。',select],
  ['image_remove_roi','删除指定选区（从 1 开始）。可以撤销。',remove],
  ['image_measure','测量当前数据层的像素强度。roi 和 channel 从 1 开始，默认用当前选区和通道。whole 为 true 时测整层。',quantify],
  ['image_zoom','放大、缩小、适应窗口、原始像素、聚焦选区或按指定百分比缩放。roi 从 1 开始。',zoom],
  ['image_tool','切换鼠标工具。Lane 和 Band 仅用于印迹或凝胶。',drawing],
  ['image_export','按原版导出定量 CSV 或带标注与比例尺的视图 PNG。',output],
] as const;
export const definitions:ToolOperation[]=catalogue.map(([name,description,schema])=>{
  const {$schema,...inputSchema}=z.toJSONSchema(schema,{target:'draft-7'});
  return {name,description,inputSchema};
});
