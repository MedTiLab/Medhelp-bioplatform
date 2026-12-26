import {z} from 'zod/v4';
import type {ToolOperation} from '../shared/bridge';

export const edit=z.strictObject({
  id:z.string().min(1).max(506).describe('原生图层编号、创建时的 id、@name:名称、@connector（唯一连线），或 @selected（唯一选中的图层）、@text:完整文字（唯一精确匹配）'),
  text:z.string().min(1).max(500).optional(),
  x:z.number().nonnegative().optional(),y:z.number().nonnegative().optional(),
  fill:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('文字颜色或形状填充色，#RRGGBB'),
  dx:z.number().optional(),dy:z.number().optional(),
  stroke:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  strokeWidth:z.number().min(.1).max(200).optional(),
  route:z.enum(['straight','elbow']).optional(),
  head:z.enum(['none','arrow','open','bar','circle','square','diamond']).optional(),
  fontSize:z.number().min(1).max(500).optional().describe('字号，单位 px'),
});
const {$schema,...inputSchema}=z.toJSONSchema(edit,{target:'draft-7'});
export const sketchEditMethod:ToolOperation={
  name:'sketch_edit',
  description:'修改当前示意图中一个图层的文字、字号、颜色、中心位置、相对位移 dx 和 dy 或连线的颜色、线宽、箭头和走向。x、y 以画板左上角为原点，单位 px。仅更改传入的属性，可撤销。',
  inputSchema,
};
