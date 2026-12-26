// Build into a new, isolated folder. Never publish an existing dist/app or reference tree.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {buildAlternative} from '../build-tools.mjs';
import {licenses} from '../licenses.mjs';
import examples from './examples.json' with {type:'json'};

const app=path.dirname(import.meta.dirname), root=path.dirname(app);
const tools=Object.keys(examples);
execFileSync('python3',['scripts/unpack.py','--check',...tools],{cwd:root,stdio:'inherit'});
const dist=path.join(root,'dist');
fs.mkdirSync(dist,{recursive:true});
const out=fs.mkdtempSync(path.join(dist,'pages-stage-'));
const define={__BP_PAGES__:'true','process.env.NODE_ENV':'"production"'};
const frame=path.join(app,'frame');
await build({
  entryPoints:[path.join(frame,'main.tsx')],outfile:path.join(out,'site.js'),
  bundle:true,minify:true,format:'esm',target:'es2022',jsx:'automatic',define,
  nodePaths:[path.join(root,'vendor/packages/sigcurve/node_modules')],
  plugins:[{name:'inline-theme',setup(b){
    b.onResolve({filter:/\.css\?inline$/},({path:file,resolveDir})=>({
      path:path.resolve(resolveDir,file.slice(0,-7)),namespace:'inline-theme'
    }));
    b.onLoad({filter:/.*/,namespace:'inline-theme'},({path:file})=>({
      contents:fs.readFileSync(file,'utf8'),loader:'text'
    }));
  }}],
});
for(const name of ['medhelp.png','medhelp-favicon.png'])
  fs.copyFileSync(path.join(frame,'public',name),path.join(out,name));
const home=fs.readFileSync(path.join(frame,'index.html'),'utf8')
  .replace('src="./main.tsx"','src="./site.js"')
  .replace('</head>','<link rel="stylesheet" href="./site.css"><link rel="stylesheet" href="./demo.css"></head>');
fs.writeFileSync(path.join(out,'index.html'),home);
fs.copyFileSync(path.join(import.meta.dirname,'demo.css'),path.join(out,'demo.css'));

// Both editors use a consecutive series of classic scripts with their own
// closures. Preserve their order and the editors' external-script-only policy.
function bundleEditor(dest){
  const index=path.join(dest,'index.html');
  const scripts=[];
  const html=fs.readFileSync(index,'utf8').replace(/<script src="(js\/[\w-]+\.js)"><\/script>/g,(_,name)=>{
    const script=path.join(dest,name);
    scripts.push(fs.readFileSync(script,'utf8'));
    return scripts.length===1?'<script src="editor.js"></script>':'';
  });
  if(!scripts.length)throw Error('未找到出图工具脚本');
  fs.writeFileSync(path.join(dest,'editor.js'),scripts.join('\n;\n'));
  fs.writeFileSync(index,html);
}

for(const id of tools){
  const plugin=await import('../'+id+'/plugin.mjs');
  const tool=await plugin[id](path.join(root,'reference',id));
  if(tool.kind!=='static'||tool.id!==id)throw Error('体验版只接入静态工具');
  const dest=path.join(out,id);
  await buildAlternative({...tool,bridgeDefine:define},dest);
  if(id==='gelfigure'||id==='blotfigure')bundleEditor(dest);
  if(id==='cytocount'){
    // Preserve the worker URL relative to the main module.
    await build({entryPoints:['app.js','engine/worker.js'].map(f=>path.join(dest,f)),
      outdir:dest,outbase:dest,bundle:true,minify:true,allowOverwrite:true,format:'esm',target:'es2022'});
  }
  tool.plugin.report();
  licenses(tool,out);
}
// GitHub Pages cannot set response headers for the app. Restrict each document separately.
const policy="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob:";
for(const file of fs.readdirSync(out,{recursive:true})){
  if(/\.(?:map|csv|tsv|xlsx?|zip|gz|jsonl|db|dmg|app|pkg|exe|msi|key|env|pem)$/i.test(file))
    throw Error('请核对在线版文件 '+file);
  if(!file.endsWith('.html')||file.startsWith('licenses/'))continue;
  const dest=path.join(out,file), html=fs.readFileSync(dest,'utf8');
  if(!html.includes('<head>'))throw Error('缺少页面头部 '+file);
  fs.writeFileSync(dest,html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer">'));
}
const dest=path.join(dist,'pages');
fs.rmSync(dest,{recursive:true,force:true});
fs.renameSync(out,dest);
console.log('在线体验版已生成到 dist/pages');
