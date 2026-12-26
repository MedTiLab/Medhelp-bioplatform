import {z} from 'zod/v4';
import type {ToolOperation} from './bridge';

// This is a text-only planning tool. Its definition must never contain
// a live layer name, an icon library entry or any other workspace data.
export const diagramMethod:ToolOperation={
  name:'sketch_diagram',
  description:'一次规划完整示意图。只提供文字和图标关键词，由本机匹配图标并排版。',
  inputSchema:{
    type:'object',additionalProperties:false,required:['title','stages','mechanisms'],
    properties:{
      title:{type:'string',description:'简短的图题。'},
      stages:{type:'array',minItems:2,maxItems:5,items:{type:'string'},
        description:'从左到右排列 2 至 5 项。每项为“标题|简短说明|英文图标搜索词”。用简短英文名词指代主要对象。'},
      mechanisms:{type:'array',maxItems:4,items:{type:'string'},
        description:'0 至 4 条并列路径，每项为“起因|中间过程|结果”。没有明确路径时填空数组。'},
      note:{type:'string',description:'仅用于说明适用范围，没有则省略。'},
    }
  }
};

const phrase=z.string().trim().min(1).max(320).regex(/^[^|｜\r\n]+$/);
const iconTerm=z.string().trim().min(1).max(80).regex(/^[a-zA-Z][a-zA-Z0-9 -]*$/);
const triplet=(last:z.ZodString)=>z.string().max(320).transform(s=>s.split(/[|｜]/))
  .pipe(z.tuple([phrase,phrase,last])).transform(fields=>fields.join('|'));
export const diagramPlan=z.object({
  title:phrase,stages:z.array(triplet(iconTerm)).min(2).max(5),
  mechanisms:z.array(triplet(phrase)).max(4),note:phrase.optional()
}).strict();

// Route creation by intent, never by subject or template name. Edits,
// questions, and explicit custom layouts stay out of the replacement path.
export const skipDrawing=/不要|请勿|禁止|先别|别画|别做|不用|不需要|不想|暂不|只读|怎么|如何|说明一下|解释|表示什么|是什么|有什么|什么意思|当前|现有|已有|原图|这[个幅张]|上[一张次]|刚才|改为|改成|替换|换成|移动|修改|打开|载入|保存|导出|撤销|删除|查看|读取|画板|画布|\b(?:instead|without|not|don't|current|edit|export|delete|explain)\b/i;
export function isDiagramRequest(text:string){
  const q=text.trim().replace(/[。！!]+$/,'');
  if(skipDrawing.test(q)||/图标|拉线|连线|箭头|图层|模板|样例|示例|坐标|像素|方框|左侧|右侧|->|→/.test(q))return false;
  if(/^(?:please )?(?:draw|create|make|illustrate|design)\s+\S/i.test(q))return true;
  const body=q.replace(/^(?:(?:请问|你|能不能|能否|能|可以|直接|麻烦|请|帮忙|帮我|为我|给我|我想要?|我需要|再|重新|从零|用中文|[，,\s]))+/,'');
  if(/^(?:绘制|绘一|画|来一张|出一张)(?!完|了|的|过).+/.test(body))return true;
  return /^(?:做|制作|生成|创建|设计|来|再来|一张|一个|一幅).*(?:图|插画|流程|机制|通路)/.test(body);
}
