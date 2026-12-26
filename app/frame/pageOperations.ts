import {z} from 'zod/v4';
import type {Reply,ToolOperation} from '../shared/bridge';
import {steps} from '../shared/steps';
import {act} from './hands';
import {toolDoc} from './observe';
import {picture,readContent} from './sight';

const within=z.string().max(20).optional();
function command<T extends z.ZodType>(name:string,description:string,readOnly:boolean,schema:T,
    execute:(doc:Document,args:z.infer<T>,busy:()=>boolean,stop:()=>boolean)=>Promise<Reply>){
  const {$schema,...inputSchema}=z.toJSONSchema(schema,{target:'draft-7'});
  const info:ToolOperation={name,description,inputSchema,readOnly};
  return {info,invoke(args:Record<string,unknown>,busy:()=>boolean,signal?:AbortSignal){
    const doc=toolDoc(), parsed=schema.safeParse(args);
    if(!doc||!parsed.success)throw Error('页面不可用或参数有误。');
    return execute(doc,parsed.data,busy,()=>!!signal?.aborted||doc!==toolDoc());
  }};
}

// Actions are scoped to the active tool's own document. Neither the settings
// dialog nor the assistant's transcript can be targeted by an element ID.
export const pageOperations=[
  command('page_content','读正文、表格和控件编号。可按 search 搜索，按 next 续读，或用 within 限定编号。',true,
    z.strictObject({search:z.string().max(120).optional(),within,from:z.int().min(0).optional()}),
    async(doc,args)=>{
      const details=readContent(doc,args);
      return {text:details.text||'没有找到匹配的内容。',details};
    }),
  command('page_picture','给用户显示页面截图。within 可指定某个控件编号。',true,
    z.strictObject({within}),async(doc,{within})=>{
      const {url,width,height}=await picture(doc,within);
      return {text:'当前页面截图',picture:url,details:{width,height}};
    }),
  command('page_operate','操作当前页。按 page.content 的编号 ref 点击、输入、选择、拖动、滚动或按键。原生方法优先。',false,
    z.strictObject({steps}),async(doc,{steps},busy,stop)=>{
      const details=await act(doc,steps,busy,stop);
      if(details.error)throw Error([...details.done,details.error].join('\n'));
      return {text:details.done.join('\n'),details};
    })
];
