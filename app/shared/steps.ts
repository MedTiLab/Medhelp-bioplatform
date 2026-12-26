import {z} from 'zod/v4';

const point=z.object({ref:z.string().max(20).optional(),x:z.number().optional(),y:z.number().optional()});
const step=point.extend({
  do:z.enum(['click','type','press','choose','drag','hover','scroll','wait']),
  text:z.string().max(200000).optional().describe('type 输入的文字；wait 要等到出现的文字'),
  value:z.string().max(400).optional().describe('choose 选下拉框里的哪一项'),
  key:z.string().max(40).optional().describe('press 的按键，如 Enter、Escape、Mod+Z、Shift+ArrowLeft'),
  button:z.enum(['left','right']).optional(),times:z.number().int().min(1).max(3).optional().describe('2 为双击'),
  hold:z.array(z.enum(['Shift','Alt','Ctrl','Meta','Mod'])).optional().describe('操作时按住的键'),
  append:z.boolean().optional().describe('type 接在原内容后面，默认替换'),enter:z.boolean().optional().describe('type 后按回车'),
  to:z.array(point).max(200).optional().describe('drag 依次经过的点，最后一个是终点'),
  dx:z.number().optional(),dy:z.number().optional().describe('scroll 的距离，正数向下'),seconds:z.number().min(0).max(30).optional()
});
export const steps=z.array(step).min(1).max(60);
