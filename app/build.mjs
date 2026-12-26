import fs from 'node:fs';
import { serveOptions } from './preview.mjs';
import { licenses } from './licenses.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { buildAlternative } from './build-tools.mjs';

const app = import.meta.dirname, root = path.dirname(app);
const devSession = process.env.BP_DEV_SESSION_DIR;
const target = devSession ? path.join(devSession,'web') : path.join(root,'dist/app');
import installed from './shared/installed.json' with {type:'json'};
const catalogue=installed;
const args = process.argv.slice(2).filter(s => s !== '--serve' && s !== '--preview');
if (args.length > 1 || (args.length && args[0]!=='frame' && !Object.hasOwn(catalogue, args[0])))
  throw new Error('可构建的工具：' + Object.keys(catalogue).join('、'));
const previewOnly=process.argv.includes('--preview');
const ids = previewOnly || args[0]==='frame' ? [] : args.length ? args : Object.keys(installed);
const full = !previewOnly && !args.length;
const out = full ? target+'.stage-'+process.pid : target;
async function loadTool(id) {
  const folder = catalogue[id];
  const source = path.resolve(root,folder.includes('/') ? folder : 'reference/'+folder);
  if (!fs.existsSync(source)) throw new Error('本地缺少 ' + folder + ' 的源码');
  const module = await import('./'+id+'/plugin.mjs');
  const tool = await module[id](source);
  if (tool.id !== id) throw new Error(id+' 注册名与工具编号不符');
  return tool;
}
const web = tool => path.join(tool.source,tool.appDir ?? 'apps/web');
const manifest = tool => path.join(root, 'vendor/packages', tool.id, 'package.json');
const needs = tool => createRequire(manifest(tool));

// Resolve bare imports from the tool's locked installation. Keep Vite's browser
// export conditions and let each dependency resolve its own nested imports.
function dependencies(tool) {
  const anchor = manifest(tool);
  return {
    name: 'tool-dependencies', enforce: 'pre',
    resolveId(id, importer, options) {
      if (!importer || !/^[a-zA-Z0-9@_]/.test(id) || id.includes(':')) return;
      if (!importer.startsWith(tool.source+path.sep) && !importer.startsWith(app+path.sep)) return;
      return this.resolve(id, anchor, {...options, skipSelf:true});
    },
  };
}

function aliases(tool) {
  const from = needs(tool);
  const alias = ['react','react-dom'].map(lib=>({
    find:new RegExp('^'+lib+'(?=/|$)'), replacement:path.dirname(from.resolve(lib+'/package.json'))
  }));
  // Tailwind resolves CSS imports separately from the JS plugin pipeline.
  if (tool.tailwind!==false) alias.push({find:/^tailwindcss$/,replacement:from.resolve('tailwindcss/index.css')});
  if (tool.id==='pstash') alias.push({find:'@xterm/xterm/css/xterm.css',replacement:from.resolve('@xterm/xterm/css/xterm.css')});
  return [...alias,...(tool.alias ?? [])];
}
const frame = await loadTool('sigcurve'), need = needs(frame);
const load = async (name) => { const m = await import(pathToFileURL(need.resolve(name)).href); return m.default?.default ?? m.default ?? m; };
const vite = await import(pathToFileURL(path.join(path.dirname(need.resolve('vite/package.json')), 'dist/node/index.js')).href);
const react = await load('@vitejs/plugin-react'), tailwind = await load('@tailwindcss/vite');
const page = (name, tool, outDir, publicDir, more) => vite.build({
  configFile: false, base: './', root: path.join(app, name), cacheDir: path.join(root,'.cache/vite',name), publicDir, logLevel: 'warn', define: tool.define,
  resolve: { alias: aliases(tool) },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 }, ...more,
});

async function buildTool(tool,dest) {
  const {id}=tool;
  if (tool.kind === 'vite') {
    const style = () => tool.tailwind !== false && tailwind();
    await page(id, tool, dest, tool.publicDir ?? path.join(web(tool),'public'), {
      plugins: [dependencies(tool), tool.plugin, tool.more, react(), style()], worker: { format: 'es', plugins: () => [dependencies(tool), tool.plugin] },
      ...tool.vite,
    });
    for (const file of tool.pages ?? []) await page(id, tool, dest, false, {
      root: web(tool), plugins: [dependencies(tool), tool.plugin, tool.page && { name: 'page-words', transformIndexHtml: { order: 'pre', handler: tool.page } }, react(), style()],
      build: { outDir: dest, emptyOutDir: false, chunkSizeWarningLimit: 4000, rollupOptions: { input: path.join(web(tool),file) } },
    });
  } else await buildAlternative(tool,dest);
  if (!fs.existsSync(path.join(dest,'index.html'))) throw new Error(id+' 缺少入口页面');
  tool.plugin?.report();
  licenses(tool,out);
}

function replaceOutput(staged,dest,previous=staged+'.previous') {
  if(fs.existsSync(dest)) fs.renameSync(dest,previous);
  try { fs.renameSync(staged,dest); }
  catch(error) {
    if(fs.existsSync(previous)) fs.renameSync(previous,dest);
    throw error;
  }
  return previous;
}

async function build(id) {
  const tool=await loadTool(id), dest=path.join(out,id);
  if (!devSession || full || tool.kind!=='vite') return buildTool(tool,dest);
  const staging=fs.mkdtempSync(path.join(devSession,'tool-'));
  try {
    await buildTool(tool,staging);
    fs.rmSync(replaceOutput(staging,dest),{recursive:true,force:true});
  } finally {
    fs.rmSync(staging,{recursive:true,force:true});
  }
}
const started = Date.now();
if (!previewOnly && (!args.length || args[0]==='frame' || !fs.existsSync(path.join(out,'index.html'))))
  await page('frame', frame, out, path.join(app, 'frame/public'), { plugins: [dependencies(frame), react()], build: {outDir:out,emptyOutDir:!args.length,chunkSizeWarningLimit:4000} });
for (let i=0;i<ids.length;i+=2) await Promise.all(ids.slice(i,i+2).map(build));
if(full) {
  const previous=replaceOutput(out,target,target+'.previous-'+process.pid);
  if(fs.existsSync(previous)) {
    if(!devSession && process.env.BP_KEEP_PREVIOUS==='1') fs.renameSync(previous,path.join(root,'dist','app-previous-'+process.pid));
    else fs.rmSync(previous,{recursive:true});
  }
}
if(!previewOnly)console.log(`已生成 ${devSession ? '开发版' : 'dist/app'}，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒`);
if (previewOnly || process.argv.includes('--serve')) {
  const port = Number(process.env.PORT) || 5280;
  const options=serveOptions(port,target);
  if(devSession) {
    const {liveReload}=await import('./dev-reload.mjs');
    options.plugins.unshift(liveReload(devSession,target,catalogue));
  }
  await vite.preview(options);
  console.log(`打开 http://127.0.0.1:${port}/`);
}
