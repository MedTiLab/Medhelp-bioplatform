// Non-Vite tools use a disposable local copy or a version-checked official UI.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
const app = import.meta.dirname;
const inDir = (dir, name) => {
  const file = path.resolve(dir, name);
  if (!file.startsWith(dir+path.sep)) throw new Error('文件超出构建目录：'+name);
  return file;
};
export function run(command, cwd, env={}) {
  return new Promise((resolve,reject)=>{
    const child=spawn(command[0],command.slice(1),{cwd,stdio:'inherit',env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',...env}});
    child.on('error', reject);
    child.on('close', n=>n===0 ? resolve() : reject(new Error(command.join(' ')+' 构建失败，退出码 '+n)));
  });
}

function copy(tool, dest) {
  const {source, plugin}=tool;
  const visit = (relative) => {
    const file=inDir(source,relative), to=inDir(dest,relative);
    if (['.git','node_modules','.DS_Store'].includes(path.basename(file))) return;
    const stat=fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error('不跟随源码中的符号链接：'+file);
    if (stat.isDirectory()) {
      fs.mkdirSync(to,{recursive:true});
      for(const child of fs.readdirSync(file)) visit(path.join(relative,child));
      return;
    }
    fs.mkdirSync(path.dirname(to),{recursive:true});
    if (!plugin || tool.ignore?.(relative) || !/\.(?:[jt]sx?|mjs|html?)$/.test(relative)) return fs.copyFileSync(file,to);
    const transform=(code,id)=>plugin.transform(code,id)?.code ?? code;
    const raw=fs.readFileSync(file,'utf8');
    if (!/\.html?$/.test(file)) return fs.writeFileSync(to, transform(raw,file));
    let i=0;
    const html=plugin.translateHtml(raw,file).replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi,(all,open,code,end)=>{
      if (!code.trim() || /\bsrc\s*=|\btype\s*=\s*['"](?!module|(?:text|application)\/javascript)/i.test(open)) return all;
      return open+transform(code, file+'.'+(++i)+'.js').replace(/<\/script/gi,'<\\/script')+end;
    });
    fs.writeFileSync(to,html);
  };
  for(const item of tool.files ?? fs.readdirSync(source)) visit(item);
}

async function bridge(tool, dest) {
  const index = path.join(dest,'index.html');
  let html = fs.readFileSync(index,'utf8');
  if (tool.page) html = tool.page(html);
  if (tool.bridge || tool.kind==='static') {
    const files=[path.join(app,'shared/switcher.ts'),tool.bridge].filter(Boolean);
    await build({stdin:{contents:files.map(f=>'import '+JSON.stringify(f)).join(';'),resolveDir:app},
      outfile:path.join(dest,'bridge.js'),bundle:true,format:'iife',minify:true,loader:{'.css':'text'},target:'es2022',define:tool.bridgeDefine});
    if(!/<\/body\s*>/i.test(html)) throw new Error(tool.id+' 缺少 body 结束标签');
    html=html.replace(/<\/body\s*>/i,'<script defer src="./bridge.js"></script>$&');
  }
  fs.writeFileSync(index,html);
}
export async function buildAlternative(tool, dest) {
  const {id,source,kind} = tool;
  if (!/^[a-z][a-z0-9-]+$/.test(id)) throw new Error('无效工具名');
  const staging = fs.mkdtempSync(path.join(path.dirname(dest),'.'+id+'-'));
  try {
    if (kind==='static') copy(tool,staging);
    else if (kind==='own-build') {
      const dir=path.resolve(app,'../.cache/build',id);
      fs.mkdirSync(dir,{recursive:true});
      const cwd=fs.mkdtempSync(path.join(dir,'run-'));
      try {
        copy(tool,cwd);
        const sub=tool.appDir ? inDir(cwd,tool.appDir) : cwd;
        if (!tool.deps || !fs.existsSync(tool.deps)) throw new Error(id+' 缺少独立依赖');
        fs.symlinkSync(tool.deps,path.join(sub,'node_modules'),'dir');
        await tool.prepare?.(cwd);
        await run(tool.command ?? ['npm','run','build'],sub,tool.env);
        fs.cpSync(inDir(sub,tool.output ?? 'dist'),staging,{recursive:true});
      } finally { fs.rmSync(cwd,{recursive:true,force:true}); }
    } else if (kind==='package') {
      if(!Object.keys(tool.versions ?? {}).length) throw new Error(id+' 未指定包版本');
      for (const [name,version] of Object.entries(tool.versions)) {
        const meta=JSON.parse(fs.readFileSync(inDir(source,'node_modules/'+name+'/package.json')));
        if (meta.version!==version) throw new Error(name+' 应为 '+version+'，本机为 '+meta.version);
      }
      await tool.mount(staging);
    } else throw new Error('未知接法：'+kind);
    await tool.finish?.(staging);
    await bridge(tool,staging);
    if(fs.existsSync(dest)) fs.renameSync(dest,staging+'.previous');
    try {fs.renameSync(staging,dest);}
    catch(error){if(fs.existsSync(staging+'.previous')) fs.renameSync(staging+'.previous',dest);throw error;}
    fs.rmSync(staging+'.previous',{recursive:true,force:true,maxRetries:3,retryDelay:100});
  } finally {fs.rmSync(staging,{recursive:true,force:true});}
}
