import type {z} from 'zod/v4';
import type {ToolApi} from './bridge';
import type {EditorMethod} from './editorMethods';
type Check=()=>void;
export function method<T extends z.ZodType>({info,schema}:EditorMethod<T>,
  run:(args:z.infer<T>,check:Check)=>Promise<string>|string){
  return {info,run(args:unknown,check:Check){
    const parsed=schema.safeParse(args);
    if(!parsed.success)throw Error('请核对 '+info.name+' 的参数。'+parsed.error.issues.map(e=>e.path.join('.')).join('、'));
    check();
    return run(parsed.data,check);
  }};
}

// Present a page's existing editor functions to Pi and stdio through one
// registry. Refresh availability on each call and return the editor's state.
export function editor(inspect:()=>Record<string,unknown>,available:()=>ReturnType<typeof method>[]):Pick<ToolApi,'inspect'|'operations'|'invoke'>{
  return {inspect,operations:()=>available().map(m=>m.info),
    async invoke(name,args,cancelled){
      const entry=available().find(m=>m.info.name===name);
      if(!entry)throw Error('当前页面或选区不能执行此方法。');
      const check=()=>{
        if(cancelled?.()||window.frameElement?.hasAttribute('inert'))throw Error('已停止或切换页面。');
      };
      const text=await entry.run(args,check);
      return {text,details:inspect()};
    }};
}
