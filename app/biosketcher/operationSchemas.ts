import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

import {diagramMethod} from '../shared/diagram.ts';
import {drawing,search} from './draw.ts';
import {sketchEditMethod} from './editMethod.ts';

export const read=z.strictObject({start:z.int().positive().optional(),count:z.int().min(1).max(100).optional()});
export const template=z.strictObject({id:z.string().regex(/^[a-z0-9_-]{1,64}$/)});
function method(name:string,description:string,schema:z.ZodObject,readOnly=false):ToolOperation{
  const {$schema,...inputSchema}=z.toJSONSchema(schema,{target:'draft-7'});
  return {name,description,inputSchema,readOnly};
}
export const methods=[
  diagramMethod,
  method('sketch_read','读取原生画板、内置模板和图层。按底层到顶层排列，start 从 1 开始，默认返回 100 层。x、y 为图层中心距画板左上角的像素数。',read,true),
  method('sketch_icons','按英文关键词搜索本机生物图标库，返回名称、许可和绘图用的 file。',search,true),
  method('sketch_draw','按 objects 从底到顶创建可编辑示意图，替换画板，可撤销。每项指定唯一 id，配 query、icon、text、shape、points 五选一。追加对象或给已有图层拉线要传 append:true，不会替换当前图。图标首选 query 英文关键词，icon 仅用 sketch_icons 的 file，size 为图标大小。x、y 是图层中心距左上角的像素数，颜色用 #rrggbb。connections 用 from、to 指向对象 id。默认附预览。',drawing),
  method('sketch_template','用 sketch_read 的 templates 中的 id 加载模板。cell 为细胞结构图，layout 为三面板。替换画板，可撤销。',template),
  sketchEditMethod,
];
