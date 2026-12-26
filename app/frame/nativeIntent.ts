import type {ToolOperation} from '../shared/bridge';

// An explicit independent check must not silently create a new analysis on
// the active page. Only handle requests that unambiguously use the full table.
export function nativeIntent(tool:string,text:string,methods:ToolOperation[]){
  const input=text.trim().replace(/[。！!]$/,'').replace(/\s+/g,'').replace(/^(?:请|帮我|麻烦|给我)+/,'');
  const operation=(name:string,args:Record<string,unknown>={})=>{
    if(!methods.some(m=>m.name===name&&m.readOnly))
      throw Error('当前没有这个原生 MCP 服务。请检查本机预览版本和原工具的安装。未改动项目。');
    return {name,args};
  };
  if(tool==='pixelogy'&&/^(?:列出|读取|查看|显示)(?:Pixelogy)?原生(?:MCP)?(?:的)?(?:内置)?(?:示例|样例)(?:目录|列表)?$/i.test(input))
    return operation('image_native_list_fixtures');
  if(tool!=='sigcurve')return;
  const match=/^(?:(?:使用|用|调用)?(?:SigCurve)?原生(?:MCP)?(?:做|运行|复核|验证)?|独立复核|复核)(?:一下)?(?:当前(?:数据)?表的?)?(.+)$/i.exec(input);
  if(!match)return;
  const what=match[1];
  if(/^描述性?统计$/.test(what))return operation('stats_native_run_descriptive');
  if(/^(?:检验前提|正态性|方差齐性|正态性和方差齐性)$/.test(what))return operation('stats_native_check_assumptions');
  const tests:[RegExp,string][]=[
    [/^welcht(?:检验)?$/i,'welch_t'],[/^(?:非配对|独立样本|student)t(?:检验)?$/i,'student_t'],
    [/^配对t(?:检验)?$/i,'paired_t'],[/^mann[-–]?whitney(?:u)?(?:检验)?$/i,'mann_whitney'],
    [/^wilcoxon(?:符号秩)?(?:检验)?$/i,'wilcoxon_signed_rank'],
  ];
  const method=tests.find(([pattern])=>pattern.test(what))?.[1];
  if(method)return operation('stats_native_run_hypothesis_test',{method});
}
