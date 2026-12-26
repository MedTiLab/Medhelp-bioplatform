export const protocols = {
  'openai-completions':'Chat Completions',
  'openai-responses':'Responses',
  'anthropic-messages':'Anthropic Messages'
};
export type Protocol=keyof typeof protocols;
export const providers={
  local:['本机模型','http://127.0.0.1:1234/v1','openai-completions',[]],
  deepseek:['DeepSeek','https://api.deepseek.com/v1','openai-completions',['deepseek-v4-flash','deepseek-v4-pro']],
  openai:['OpenAI','https://api.openai.com/v1','openai-responses',['gpt-5.4','gpt-5.4-mini','gpt-5.5']],
  anthropic:['Claude','https://api.anthropic.com','anthropic-messages',['claude-sonnet-4-6','claude-opus-4-7','claude-haiku-4-5']],
  qwen:['阿里云百炼','https://dashscope.aliyuncs.com/compatible-mode/v1','openai-completions',['qwen3.8-max','qwen3.7-plus']],
  glm:['智谱 GLM','https://open.bigmodel.cn/api/paas/v4','openai-completions',['glm-5.2','glm-5.1']],
  kimi:['Kimi','https://api.moonshot.cn/v1','openai-completions',['kimi-k3','kimi-k2.7-code']],
  custom:['自定义 HTTPS 服务','','openai-completions',[]]
} as const;
export type Provider=keyof typeof providers;
export type McpAccess='read'|'confirm'|'direct';
export interface AgentSettings {
  mcpAccess?:McpAccess;
  mode:'commands'|'pi';
  provider:Provider;
  api:Protocol;
  baseUrl:string;
  model:string;
  access:McpAccess;
  sharePage?:boolean;
  mcp:boolean;
  servers?:{name:string;url:string;enabled:boolean;tool?:string}[];
}
export const defaults:AgentSettings={mode:'pi',provider:'local',api:'openai-completions',
  baseUrl:providers.local[1],model:'',access:'confirm',mcp:false};

export function endpoint(provider:Provider,value:string,api:Protocol){
  if(!Object.hasOwn(providers,provider)||!Object.hasOwn(protocols,api)||value.length>512)throw Error('请检查服务商和 API 设置。');
  let url:URL;
  try{url=new URL(value);}catch{throw Error('请填写有效的 API 地址。');}
  if(url.username||url.password||url.search||url.hash||!/^\/(?:[\w.-]+\/)*[\w.-]*$/.test(url.pathname))
    throw Error('地址不能包含密钥、参数或片段。');
  const loopback=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(provider==='local'){
    if(!loopback||!['http:','https:'].includes(url.protocol))throw Error('请使用 127.0.0.1、localhost 或 [::1] 的本机地址。');
    if(url.hostname==='localhost')url.hostname='127.0.0.1';
  }else if(url.protocol!=='https:'||loopback)throw Error('外部模型服务必须使用 HTTPS。');
  let base=url.href.replace(/\/$/,'');
  if(api==='anthropic-messages')base=base.replace(/\/v1$/,'');
  if(provider!=='local'&&provider!=='custom'&&base!==providers[provider][1])throw Error('服务地址与所选服务商不符。');
  if(provider==='anthropic'&&api!=='anthropic-messages')throw Error('Claude 请选择 Anthropic Messages。');
  return base;
}
export const localEndpoint=(value:string)=>endpoint('local',value,'openai-completions');
export function validModel(value:string){
  return typeof value==='string'&&/^[a-zA-Z0-9._:/@+\[\]-]{1,180}$/.test(value);
}
