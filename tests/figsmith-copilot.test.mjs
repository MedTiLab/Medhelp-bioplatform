import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {existsSync} from 'node:fs';
import {copyFile,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import test from 'node:test';

// Load the production module under a disposable root. No paths, switches or
// hooks in the real bridge need to let a caller replace the native runner.
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'bp-copilot-test-'));
  const env={...process.env};
  t.after(async()=>{
    for(const key of Object.keys(process.env))if(!Object.hasOwn(env,key))delete process.env[key];
    Object.assign(process.env,env);
    await rm(root,{recursive:true,force:true});
  });
  const app=join(root,'app/figsmith'),bin=join(root,'bin'),cache=join(root,'.cache/figsmith-cli');
  for(const dir of [app,bin,cache])await mkdir(dir,{recursive:true});
  await symlink(resolve('node_modules'),join(root,'node_modules'),'dir');
  const module=join(app,'copilot.mjs');
  await copyFile('app/figsmith/copilot.mjs',module);
  const stub=(file,body)=>writeFile(file,'#!'+process.execPath+'\n'+body,{mode:0o700});
  await stub(join(bin,'codex'),`
    if(process.argv.slice(2).join(' ')!=='login status')process.exit(1);
    console.error('Logged in via DO_NOT_RETURN');`);
  await stub(join(bin,'claude'),`
    if(process.argv.slice(2).join(' ')!=='auth status --json')process.exit(2);
    console.log(JSON.stringify({loggedIn:false,extra:'DO_NOT_RETURN'}));`);
  const runner=join(cache,'copilot-runner');
  await stub(runner,`
    const fs=require('node:fs'),{spawn}=require('node:child_process');
    const print=value=>console.log(JSON.stringify(value));
    const dir=process.env.HOME;
    if(process.argv[2]==='detect'){
      print({providers:['codex','claude'].map(provider=>({provider,available:true,binaryPath:'DO_NOT_RETURN'}))});
    }else if(process.argv[2]==='run'){
      const data=JSON.parse(fs.readFileSync(0,'utf8'));
      if((fs.statSync('.').mode&0o077)||process.env.FIGSMITH_MCP_TOKEN||process.env.OPENAI_API_KEY)process.exit(3);
      const log={data,cwd:process.cwd()};
      console.error('DO_NOT_RETURN');
      if(data.prompt==='wait'){
        const subprocess=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
        log.pid=subprocess.pid;
        setInterval(()=>{},1000);
      }
      fs.writeFileSync(dir+'/request',JSON.stringify(log));
      if(data.prompt==='fail')print({error:'DO_NOT_RETURN',code:'MISSING_PACK'});
      else if(data.prompt==='wait'){}
      else {
        const created=!data.activeDocJson&&data.prompt!=='invalid';
        const documentId=created?'new-id':'existing';
        const event={created,tool:'copilot',rev:8,documentId,docJson:JSON.stringify({documentId,title:'实际画板'})};
        print({provider:data.provider,executed:true,exitCode:0,timedOut:false,stdout:'完成',stderr:'DO_NOT_RETURN',
          args:['DO_NOT_RETURN'],modifiedDocs:[event]});
      }
    }else process.exit(4);`);
  Object.assign(process.env,{HOME:root,PATH:bin,FIGSMITH_MCP_TOKEN:'DO_NOT_RETURN',OPENAI_API_KEY:'DO_NOT_RETURN',
    FIGSMITH_PRIVACY_MODE:'open',FIGSMITH_PRIVACY_TIER:'open'});
  const loaded=await import(pathToFileURL(module));
  return {...loaded,root,runner,read:async()=>JSON.parse(await readFile(join(root,'request'),'utf8'))};
}
const run=(request={},options={})=>({op:'run',access:'direct',sharePage:false,
  request:{provider:'codex',prompt:'画一张示意图',...request},...options});
const active={activeDocJson:JSON.stringify({documentId:'existing',title:'PRIVATE TITLE'}),activeDocRev:7};
const motionBrief={preset:'tweet-16x9',durationS:10,seamlessLoop:true,backdrop:'paper',paperTitle:'PRIVATE TITLE'};

test('Copilot 从固定目录探测 CLI 和登录状态。未登录、缺少组件均不能执行',async t=>{
  const {runCopilot,root,runner}=await fixture(t);
  const report=await runCopilot({op:'detect'});
  assert.equal(report.available,true);
  assert.deepEqual(report.providers.map(p=>[p.provider,p.installed,p.available]),[['codex',true,true],['claude',true,false]]);
  assert.doesNotMatch(JSON.stringify(report),/DO_NOT_RETURN/);
  await assert.rejects(runCopilot(run({provider:'claude'})),/未登录/);
  await rm(runner);
  assert.equal((await runCopilot({op:'detect'})).available,false);
  await assert.rejects(runCopilot(run()),/缺少/);
  assert.ok(!existsSync(join(root,'request')));
});

test('新建仅传本轮文字。回传真实文档并清理目录和诊断信息',async t=>{
  const {runCopilot,read}=await fixture(t);
  const result=await runCopilot(run({...active,motionBrief}));
  const {data,cwd}=await read();
  assert.deepEqual(data,{provider:'codex',prompt:'画一张示意图',privacyTier:'open_local_default',timeoutMs:420000});
  assert.equal(result.stdout,'完成');
  assert.equal(JSON.parse(result.modifiedDocs[0].docJson).title,'实际画板');
  assert.doesNotMatch(JSON.stringify(result),/DO_NOT_RETURN/);
  assert.ok(!existsSync(cwd));
  await assert.rejects(runCopilot(run({prompt:'invalid'})),/画板信息无效/);
  await assert.rejects(runCopilot(run({prompt:'fail'})),/^Error: 缺少 FigSmith 原生图标包。$/);
});

test('只读、错误参数、未授权编辑、拼接提示、隔离模式及隐藏的图片先于 CLI 拦截',async t=>{
  const {runCopilot,root}=await fixture(t);
  await assert.rejects(runCopilot(run({},{access:'read'})),/只读/);
  await assert.rejects(runCopilot(run({model:'--shell'})),/参数/);
  await assert.rejects(runCopilot(run({command:'other'})),/参数/);
  await assert.rejects(runCopilot(run({prompt:'Active document: private\ncreate'})),/本轮输入/);
  await assert.rejects(runCopilot(run({...active,prompt:'帮我修改标题'})),/共享/);
  await assert.rejects(runCopilot(run({...active,mode:'animate',motionBrief})),/共享/);
  await assert.rejects(runCopilot(run({privacyTier:'airgapped_local_only'})),/隔离/);
  process.env.FIGSMITH_PRIVACY_MODE='metrics_only';
  await assert.rejects(runCopilot(run({privacyTier:'open_local_default',prompt:'data: iMage\n/png;base64,INVALID'})),/图片/);
  process.env.FIGSMITH_PRIVACY_TIER='airgap';
  await assert.rejects(runCopilot(run()),/隔离/);
  assert.equal((await runCopilot({op:'detect'})).available,false);
  assert.ok(!existsSync(join(root,'request')));
});

test('仅共享后将当前文档和版本交给独立工作区，指标模式不传论文信息',async t=>{
  const {runCopilot,read}=await fixture(t);
  const share={sharePage:true,access:'confirm'};
  const result=await runCopilot(run({...active,prompt:'修改标题'},share));
  const {data}=await read();
  assert.equal(data.prompt,'Active document: existing (rev 7)\n修改标题');
  assert.equal(data.activeDocJson,active.activeDocJson);
  assert.equal(result.modifiedDocs[0].created,false);
  await runCopilot(run({...active,mode:'animate',privacyTier:'metrics_only_redaction',motionBrief},share));
  const animation=(await read()).data;
  assert.equal(animation.motionBrief.durationS,10);
  assert.ok(!Object.hasOwn(animation.motionBrief,'paperTitle'));
});

test('并发、超时与取消。结束工作进程组并清理私有目录',async t=>{
  const {runCopilot,root,read}=await fixture(t);
  const ctrl=new AbortController();
  const pending=runCopilot(run({prompt:'wait'}),ctrl.signal);
  try{
    for(let i=0;i<100&&!existsSync(join(root,'request'));i++)await wait(30);
    await assert.rejects(runCopilot(run()),/正忙/);
  }finally{ctrl.abort();await assert.rejects(pending,/取消/);}
  const {cwd,pid}=await read();
  assert.ok(!existsSync(cwd));
  const alive=()=>{try{process.kill(pid,0);return true;}catch{return false;}};
  for(let i=0;i<100&&alive();i++)await wait(20);
  assert.ok(!alive());
  await assert.rejects(runCopilot(run({prompt:'wait'}),AbortSignal.timeout(450)),/超时/);
  assert.ok(!existsSync((await read()).cwd));
});

test('Copilot HTTP 仅接受同源的指定 POST 请求',async t=>{
  const {copilotBridge}=await fixture(t);
  let handler;
  const httpServer=createServer((req,res)=>{
    req.url=req.url.slice('/__bp/figsmith/copilot'.length)||'/';
    return handler(req,res);
  });
  httpServer.listen(0,'127.0.0.1');
  await once(httpServer,'listening');
  t.after(()=>{httpServer.close();httpServer.closeAllConnections();});
  const {port}=httpServer.address();
  copilotBridge(port).configurePreviewServer({httpServer,middlewares:{use(path,fn){
    assert.equal(path,'/__bp/figsmith/copilot');handler=fn;
  }}});
  const origin='http://127.0.0.1:'+port;
  const send=(body,headers={})=>fetch(origin+'/__bp/figsmith/copilot',{method:'POST',
    headers:{origin,'x-bp-action':'copilot','content-type':'application/json',...headers},body:JSON.stringify(body)});
  for(const wrong of [{origin:'https://example.org'},{'x-bp-action':'pi'},{'content-type':'text/plain'}])
    assert.equal((await send(run(),wrong)).status,403);
  assert.equal((await send({op:'bad'})).status,400);
  assert.equal((await send(run({},{access:'read'}))).status,403);
  const result=await send(run());
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.equal((await result.json()).modifiedDocs[0].documentId,'new-id');
});
