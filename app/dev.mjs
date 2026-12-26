import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,watch,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {dirname,join} from 'node:path';
import {devRevisionPath} from './dev-reload.mjs';

const app=import.meta.dirname, root=dirname(app);
const port=Number(process.env.PORT ?? 5283);
if(!Number.isInteger(port) || port<1 || port>65535) throw new Error('PORT 必须是 1 到 65535 之间的整数。');
const host='127.0.0.1', origin=`http://${host}:${port}`;

async function portConflict() {
  const probe=createServer();
  probe.listen(port,host);
  try {
    await once(probe,'listening');
  } catch(error) {
    if(error.code!=='EADDRINUSE') throw error;
    try {
      const response=await fetch(origin+devRevisionPath,{
        headers:{Accept:'text/plain'},redirect:'error',signal:AbortSignal.timeout(1500),
      });
      if(response.ok && /^[a-f0-9-]{36}$/.test(await response.text())) {
        return {code:0,message:`[开发] 服务已在运行。打开 ${origin}/`};
      }
    } catch { /* The listener may not speak HTTP. */ }
    return {code:1,message:`[开发] 端口 ${port} 已被其他服务占用。可通过 PORT 指定另一个端口。`};
  }
  await new Promise(resolve=>probe.close(resolve));
}

const conflict=await portConflict();
if(conflict) {
  const stream=conflict.code ? process.stderr : process.stdout;
  await new Promise(resolve=>stream.write(conflict.message+'\n',resolve));
  process.exit(conflict.code);
}

const cache=join(root,'.cache');
mkdirSync(cache,{recursive:true});
const session=mkdtempSync(join(cache,'dev-'));
const env={...process.env,PORT:String(port),BP_DEV_SESSION_DIR:session};
const catalogue=join(app,'shared','installed.json');
const pending=new Set(['all']);
let failed=[], active, build, preview, timer, stopping=false;

function launch(args) {
  const child=spawn(process.execPath,args,{cwd:root,env,stdio:'inherit',detached:process.platform!=='win32'});
  return {child,exited:once(child,'close')};
}

function changedTarget(file) {
  if(!file) return 'all';
  const [dir,name]=file.split(/[\\/]/);
  if(file.split(/[\\/]/).some(part=>part.startsWith('.') || part.endsWith('~'))) return;
  // The preview process watches its own server-side imports.
  if(['desktop','mcp','pi','preview.mjs','dev-reload.mjs','dev.mjs'].includes(dir)) return;
  if(dir==='frame') return 'frame';
  try {
    const tools=JSON.parse(readFileSync(catalogue,'utf8'));
    const tool=dir==='i18n' ? name?.split('.')[0] : dir;
    return Object.hasOwn(tools,tool) ? tool : 'all';
  } catch {
    return 'all';
  }
}

async function rebuild() {
  while(pending.size && !stopping) {
    const targets=new Set([...failed,...pending]);
    pending.clear();
    failed=targets.has('all') ? ['all'] : [...targets];
    try {
      for(const target of failed) {
        if(stopping) return;
        console.log(`[开发] 正在构建 ${target==='all' ? '全部页面' : target}…`);
        build=launch(['app/build.mjs',...(target==='all' ? [] : [target])]);
        try {
          const [code]=await build.exited;
          if(code!==0) throw new Error(`${target} 构建失败`);
        } finally {
          rmSync(join(session,`web.stage-${build.child.pid}`),{recursive:true,force:true});
          build=undefined;
        }
      }
      if(stopping) return;
      failed=[];
      writeFileSync(join(session,'revision.tmp'),randomUUID());
      renameSync(join(session,'revision.tmp'),join(session,'revision'));
      if(!preview) {
        const conflict=await portConflict();
        if(stopping) return;
        if(conflict) {
          (conflict.code ? console.error : console.log)(conflict.message);
          void shutdown(conflict.code);
          return;
        }
        preview=launch(['--watch','--watch-preserve-output','app/build.mjs','--preview']);
        void preview.exited.then(([code])=>{
          if(!stopping) void shutdown(code || 1);
        },error=>{
          console.error(error);
          if(!stopping) void shutdown(1);
        });
      } else {
        console.log('[开发] 已通知浏览器刷新。');
      }
    } catch(error) {
      if(!stopping) console.error(`[开发] ${error.message}。修正后保存会重试。`);
    }
  }
}

function startBuild() {
  if(!active && !stopping) active=rebuild().finally(()=>{active=undefined;});
}

const watcher=watch(app,{recursive:true},(_event,file)=>{
  const target=changedTarget(file);
  if(!target) return;
  pending.add(target);
  clearTimeout(timer);
  timer=setTimeout(startBuild,180);
});
watcher.on('error',error=>{
  console.error(error);
  void shutdown(1);
});

async function shutdown(code) {
  if(stopping) return;
  stopping=true;
  watcher.close();
  clearTimeout(timer);
  const children=[build,preview].filter(Boolean);
  for(const {child} of children) {
    if(!child.pid) continue;
    try {
      if(process.platform==='win32') child.kill();
      else process.kill(-child.pid,'SIGTERM');
    } catch(error) {
      if(error.code!=='ESRCH') console.error(error);
    }
  }
  await Promise.allSettled([active,...children.map(child=>child.exited)]);
  rmSync(session,{recursive:true,force:true});
  process.exitCode=code;
}
process.on('SIGINT',()=>{void shutdown(0);});
process.on('SIGTERM',()=>{void shutdown(0);});
startBuild();
