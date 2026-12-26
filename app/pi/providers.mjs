import { homedir } from 'node:os';
import { createHash,randomUUID } from 'node:crypto';
import { mkdirSync,readFileSync,writeFileSync,renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { endpoint,protocols,providers,validModel } from '../shared/pi.ts';

export class PiError extends Error {}
export const config=z.object({
  provider:z.enum(Object.keys(providers)),api:z.enum(Object.keys(protocols)).default('openai-completions'),
  baseUrl:z.string().max(512),model:z.string().max(180),access:z.enum(['read','confirm','direct']),
  // Present only for a connection test. A chat request normally uses the stored key.
  key:z.string().trim().max(4096).regex(/^[\x21-\x7e]*$/).optional()
}).strict();

function location(s){
  const baseUrl=endpoint(s.provider,s.baseUrl,s.api);
  const root=process.env.BP_PI_HOME||join(homedir(),'.bioplatform','pi');
  const hash=createHash('sha256').update(s.provider+'\n'+baseUrl).digest('hex');
  return {root,path:join(root,hash+'.json'),baseUrl};
}
export function connection(s){
  const {path,baseUrl}=location(s);
  let saved;
  try{saved=JSON.parse(readFileSync(path,'utf8')).key;}catch(e){if(e.code!=='ENOENT')throw new PiError('无法读取本机密钥。');}
  return {baseUrl,key:s.key||saved||'',hasKey:!!saved};
}
export function credentials(s){
  const info=connection(s);
  if(s.provider!=='local'&&!info.key)throw new PiError('请在设置中输入该服务的 API 密钥。');
  return info;
}
export function auth(api,key){
  return api==='anthropic-messages'?{'anthropic-version':'2023-06-01',...(key?{'x-api-key':key}:{})}:
    key?{authorization:'Bearer '+key}:{};
}
export async function configure(body,signal){
  const {op,settings}=z.object({op:z.enum(['status','save','clear','models']),settings:config}).strict().parse(body);
  const {root,path}=location(settings);
  if(op==='status')return {hasKey:connection({...settings,key:undefined}).hasKey};
  if(op==='save'||op==='clear'){
    if(op==='save'&&!settings.key)throw new PiError('请填写 API 密钥。');
    mkdirSync(root,{recursive:true,mode:0o700});
    const tmp=path+'.'+randomUUID();
    writeFileSync(tmp,JSON.stringify({key:op==='clear'?'':settings.key}),{mode:0o600,flag:'wx'});
    renameSync(tmp,path);
    return {hasKey:op==='save'};
  }
  const {baseUrl,key}=credentials(settings);
  const api=settings.api;
  try{
    const response=await fetch(baseUrl+(api==='anthropic-messages'?'/v1/models':'/models'),{
      headers:auth(api,key),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
    if(!response.ok)throw Error();
    const data=await response.json();
    const models=[...new Set(data.data.map(m=>m.id).filter(validModel))].slice(0,512);
    if(!models.length)throw Error();
    return {models};
  }catch{throw new PiError('没有获取到模型。请检查地址和密钥，或手动填写模型名称。');}
}
