// Both Pi and the stdio shortcuts use the same validated FigSmith commands.
import {pathwayMethod,pathwayPlan} from '../shared/pathway';
import {composePathway} from './nativeCopilot';
import { z } from 'zod/v4';
import type { Reply, ToolApi, ToolOperation } from '../shared/bridge';
import { draw, exportFile, icons, inspect, plot, read } from './draw';
import {figureCommands} from './commands';

type Result = {picture?: string; message?: string} & Record<string, unknown>;
function command<T extends z.ZodType>({name,description,schema,readOnly=false}:
  {name:string;description:string;schema:T;readOnly?:boolean},run:(p:z.infer<T>,cancelled?:()=>boolean)=>Promise<Result>) {
  const {$schema,...inputSchema} = z.toJSONSchema(schema, {target:'draft-7'});
  const info: ToolOperation = {name,description,inputSchema,readOnly};
  return {info, async invoke(args: Record<string,unknown>,cancelled?:()=>boolean): Promise<Reply> {
    const parsed = schema.safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error('请检查组图参数 ' + (issue.path.join('.') || name) + '。' + issue.message);
    }
    const {message,picture,...details} = await run(parsed.data,cancelled);
    return {text: message ?? description, details, picture};
  }};
}
const commands = [
  command(figureCommands.read,read),
  command(figureCommands.icons,icons),
  command(figureCommands.draw,draw),
  command(figureCommands.plot,plot),
  command(figureCommands.export,exportFile),
];

export const figureOperations: Required<Pick<ToolApi,'operations'|'inspect'|'invoke'>> = {
  operations: () => [...commands.map(c => c.info),pathwayMethod],
  inspect,
  async invoke(name, args, cancelled) {
    if(name===pathwayMethod.name){
      const plan=pathwayPlan.safeParse(args);
      if(!plan.success)throw Error('请核对通路中的节点和连接。');
      const {message,picture,...details}=await composePathway(plan.data,cancelled);
      return {text:message,picture,details};
    }
    const command = commands.find(c => c.info.name === name);
    if (!command) throw new Error('没有这个组图操作。');
    return command.invoke(args,cancelled);
  },
};
