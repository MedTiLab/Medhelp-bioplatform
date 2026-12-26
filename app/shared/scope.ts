// A negative or explanatory question may quote a command verbatim.
// This can only remove write permission, never select an action.
export function wantsAdvice(text:string){
  const question=text.replace(/[“「"]([^”」"]*)[”」"]/g,'').trim();
  return /(?:先别|别执行|不要(?:执行|操作)|只(?:想问|回答|解释|说明|讨论)|为什么|怎么回事|什么意思|如何操作|能做什么)|^(?:请问|请|你|能不能|可以|能否|我想知道|帮我|一下|先|\s)*(?:怎样|怎么|如何|解释|讲讲|说明|分析一下原因|区别|为啥|有没有|是否|能做|支持哪些)|^(?:请|先|麻烦|\s)*(?:别动|别改|不要|不用执行)|^(?:how|why|what|explain|do not|don't)\b/i.test(question);
}

// Navigation is local. Models never need other pages' operations or panels.
const prefixes:Record<string,string>={
  sigcurve:'stats',pixelogy:'image',flowcyto:'flow',figsmith:'figure',biosketcher:'sketch'
};
export function localMethod(tool:string,name:string){
  return name.startsWith((prefixes[tool]??tool)+'_')||
    ['page_content','page_picture','page_operate'].includes(name)||/^mcp__\d+__/.test(name);
}
export function localAction({id}:{id:string}){
  return id.startsWith('tool:')||id.startsWith('option:')||id==='host:undo';
}
