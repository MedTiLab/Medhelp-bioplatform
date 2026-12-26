import {build} from 'esbuild';
import {existsSync,readFileSync,mkdirSync,readdirSync,copyFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve,join} from 'node:path';

function piSdk(root){
  const base=process.env.BP_PI_RUNTIME || join(homedir(),'.medhelp/pi/runtime/0.84.3',process.platform+'-'+process.arch);
  for(const dir of [root,base]){
    const scope=join(dir,'node_modules/@earendil-works');
    for(const path of [scope,join(scope,'pi-coding-agent/node_modules/@earendil-works')]){
      const info=['pi-agent-core','pi-ai'].map(name=>join(path,name,'package.json'));
      if(!info.every(p=>existsSync(p)))continue;
      const [core,ai]=info.map(p=>JSON.parse(readFileSync(p)));
      if(core.version===ai.version&&core.version==='0.84.3'&&[core,ai].every(p=>p.license==='MIT'))return path;
    }
  }
  throw Error('没有找到本机 Pi 0.84.3 运行库，检查 BP_PI_RUNTIME。');
}

// Collect notices only for libraries that contributed code to the output.
function notices(root,results,dir){
  const packages=new Map();
  for(const {metafile} of results)for(const out of Object.values(metafile.outputs)){
    for(const [src,item] of Object.entries(out.inputs)){
      if(!item.bytesInOutput||!src.includes('node_modules/'))continue;
      const parts=resolve(root,src).split('/node_modules/');
      const [first,second]=parts.pop().split('/');
      const name=first.startsWith('@')?first+'/'+second:first;
      const folder=join(parts.join('/node_modules/'),'node_modules',name);
      const pkg=JSON.parse(readFileSync(join(folder,'package.json')));
      packages.set(name+'@'+pkg.version,{folder,license:pkg.license,author:pkg.author});
    }
  }
  mkdirSync(dir,{recursive:true});
  for(const [pkg,{folder,license,author}] of packages){
    if(!['MIT','Apache-2.0','ISC','BSD-3-Clause','BSD-2-Clause'].includes(license))throw Error('检查依赖许可 '+pkg);
    const files=readdirSync(folder).filter(f=>/^(license|licence|notice|copying)(\..*)?$/i.test(f));
    for(const f of files)copyFileSync(join(folder,f),join(dir,pkg.replace('/','-')+'-'+f));
    if(!files.length){
      if(license!=='MIT'||typeof author!=='string')throw Error('缺少许可声明 '+pkg);
      const mit=readFileSync(join(root,'node_modules/zod/LICENSE'),'utf8');
      const text=mit.slice(mit.indexOf('Permission is hereby granted'));
      if(!text.startsWith('Permission'))throw Error('缺少 MIT 许可正文');
      writeFileSync(join(dir,pkg.replace('/','-')+'-LICENSE'),pkg+'\nMIT License\n\nCopyright (c) '+author+'\n\n'+text);
    }
  }
  writeFileSync(join(dir,'packages.json'),JSON.stringify(Object.fromEntries([...packages].map(([name,p])=>[name,p.license])),null,2)+'\n');
  return packages.size;
}

export async function packRuntime(root,target){
  const sdk=piSdk(root);
  const base={absWorkingDir:root,platform:'node',target:'node24',bundle:true,format:'esm',
    legalComments:'inline',metafile:true,logLevel:'warning',
    banner:{js:"import {createRequire as _bpRequire} from 'node:module'; const require=_bpRequire(import.meta.url);"}};
  const providers=['openai-completions','openai-responses','anthropic-messages'];
  const code=[
    "import {Agent} from './pi-agent-core/dist/index.js';",
    ...providers.map((api,i)=>"import {streamSimple as s"+i+"} from './pi-ai/dist/api/"+api+".js';"),
    "const streams={"+providers.map((api,i)=>JSON.stringify(api)+':s'+i).join(',')+"};",
    "export async function loadPi(api){if(!Object.hasOwn(streams,api))throw Error('未知 API');return {Agent,streamSimple:streams[api],version:'0.84.3'};}"
  ].join('\n');
  const results=await Promise.all([
    build({...base,stdin:{contents:code,resolveDir:sdk},outfile:join(target,'app/pi/runtime.mjs')}),
    build({...base,entryPoints:['app/mcp/server.mjs'],outfile:join(target,'app/mcp/server.mjs')}),
    build({...base,stdin:{contents:"export {z} from 'zod';",resolveDir:root},outfile:join(target,'node_modules/zod/index.js')}),
    build({...base,stdin:{contents:"export {z} from 'zod/v4';",resolveDir:root},outfile:join(target,'node_modules/zod/v4.js')})
  ]);
  writeFileSync(join(target,'node_modules/zod/package.json'),JSON.stringify({type:'module',exports:{'.':'./index.js','./v4':'./v4.js'}}));
  return notices(root,results,join(target,'licenses/modules'));
}
