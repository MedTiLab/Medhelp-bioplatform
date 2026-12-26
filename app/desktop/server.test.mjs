// node --test app/desktop/server.test.mjs
// BP_DESKTOP_BROWSER=1 also exercises Chrome and the asset pack.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {get} from 'node:http';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import test from 'node:test';
import {tokenPath} from '../mcp/bridge.mjs';
import {RETIRED,SHOWN} from '../shared/tools.ts';
import {startServer} from './server.mjs';

async function listen(t,target) {
  const server=await startServer({port:0,target});
  const {port,address}=server.address();
  assert.equal(address,'127.0.0.1');
  t.after(async()=>{
    const closed=once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  return 'http://'+address+':'+port;
}

const health={app:'medhelp-bioplatform',ready:true,version:1};
function post(origin,path,action,data) {
  return fetch(origin+path,{method:'POST',headers:{
    origin,'content-type':'application/json','x-bp-action':action
  },body:JSON.stringify(data)});
}
function rawStatus(url,path,headers={}) {
  return new Promise((resolve,reject)=>{
    get(url,{path,headers},res=>{res.resume();resolve(res.statusCode);}).once('error',reject);
  });
}

test('desktop loopback service',async t=>{
  const temp=await mkdtemp(join(tmpdir(),'bioplatform-web-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const root=join(temp,'web');
  await mkdir(join(root,'sigcurve'),{recursive:true});
  await writeFile(join(root,'index.html'),'首页');
  await writeFile(join(root,'sigcurve/index.html'),'SigCurve');
  await writeFile(join(root,'样例.wasm'),'0123456789');
  await writeFile(join(root,'empty.mjs'),'');
  await writeFile(join(temp,'private.txt'),'must not be served');
  await symlink(temp,join(root,'outside'));
  for (const {id} of RETIRED) {
    await mkdir(join(root,id));
    await writeFile(join(root,id,'index.html'),'retired');
  }
  const url=await listen(t,root), port=Number(new URL(url).port);
  const wasm='/'+encodeURIComponent('样例.wasm');
  await t.test('loopback only, security headers, health and static indexes',async()=>{
    const probe=await fetch(url+'/__bp/health');
    assert.deepEqual(await probe.json(),health);
    assert.equal(probe.headers.get('cache-control'),'no-store');
    const page=await fetch(url+'/?tool=sigcurve');
    assert.equal(await page.text(),'首页');
    assert.equal(page.headers.get('cross-origin-opener-policy'),'same-origin');
    assert.equal(page.headers.get('cross-origin-embedder-policy'),'require-corp');
    assert.equal(page.headers.get('cross-origin-resource-policy'),'same-origin');
    assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'self'/);
    assert.equal(page.headers.get('x-content-type-options'),'nosniff');
    const redirect=await fetch(url+'/sigcurve?tab=1',{redirect:'manual'});
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get('location'),'/sigcurve/?tab=1');
    assert.equal(await (await fetch(url+'/sigcurve/?tab=1')).text(),'SigCurve');
    assert.equal((await fetch(url+'/missing')).status,404);
    for (const {id} of RETIRED) {
      assert.equal((await fetch(url+'/'+id+'/')).status,404,id);
      assert.equal((await fetch(url+'/'+id+'/api/projects')).status,404,id);
    }
    assert.equal((await fetch(url+'/',{method:'POST'})).status,405);
    assert.equal((await fetch(url+'/__bp/pi-other')).status,404);
  });
  await t.test('reject foreign requests and prevent access outside the web root',async()=>{
    for (const headers of [{host:'localhost:'+port},{origin:'null'},{origin:'http://127.0.0.1:1'},
      {'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'}]){
      assert.equal(await rawStatus(url,'/__bp/health',headers),403);
    }
    for (const path of ['//other.invalid/','/../private.txt','/%2e%2e/private.txt',
      '/%00','/%5c','/bad%path','/outside/web/../private.txt']){
      assert.ok([400,404].includes(await rawStatus(url,path)),path);
    }
    assert.equal(await rawStatus(url,'/outside/private.txt'),404);
    assert.equal(await rawStatus(url,'/__bp/pi/settings',{origin:'https://other.invalid'}),403);
    assert.equal(await rawStatus(url,'/__bp/library/search',{'sec-fetch-site':'cross-site'}),403);
  });
  await t.test('streaming, HEAD, MIME, byte ranges and empty files',async()=>{
    const head=await fetch(url+wasm,{method:'HEAD'});
    assert.equal(head.headers.get('content-type'),'application/wasm');
    assert.equal(head.headers.get('content-length'),'10');
    assert.equal(head.headers.get('accept-ranges'),'bytes');
    assert.equal(await head.text(),'');
    const empty=await fetch(url+'/empty.mjs');
    assert.match(empty.headers.get('content-type'),/javascript/);
    assert.equal(await empty.text(),'');
    for(const [range,indices,text] of [['0-0','0-0','0'],['2-5','2-5','2345'],['7-','7-9','789'],
      ['-2','8-9','89'],['8-99','8-9','89']]){
      const res=await fetch(url+wasm,{headers:{range:'bytes='+range}});
      assert.equal(res.status,206);
      assert.equal(res.headers.get('content-range'),'bytes '+indices+'/10');
      assert.equal(res.headers.get('content-length'),String(text.length));
      assert.equal(await res.text(),text);
    }
    for(const range of ['-0','11-','8-7','0-2,6-9']) {
      const res=await fetch(url+wasm,{headers:{range:'bytes='+range}});
      assert.equal(res.status,416);
      assert.equal(res.headers.get('content-range'),'bytes */10');
    }
  });
  await t.test('Pi configuration and local-only MCP live page channel without a model',async t=>{
    assert.equal((await fetch(url+'/__bp/pi')).status,403);
    const previous=process.env.BP_PI_HOME;
    process.env.BP_PI_HOME=join(temp,'pi');
    t.after(()=>{if (previous===undefined) delete process.env.BP_PI_HOME; else process.env.BP_PI_HOME=previous;});
    const settings={provider:'local',baseUrl:'http://127.0.0.1:1234/v1',access:'read',model:''};
    const status=await post(url,'/__bp/pi/settings','pi',{op:'status',settings});
    assert.deepEqual(await status.json(),{hasKey:false});
    const response=await post(url,'/__bp/pi/mcp-config','pi',{});
    assert.equal((await response.json()).mcpServers.bioplatform.env.BP_PORT,String(port));
    assert.equal((await post(url,'/__bp/mcp/call','page',{op:'pages'})).status,403);
    const path=tokenPath(port);
    assert.ok(!existsSync(path),'测试不覆盖已有连接文件');
    for (const args of [
      {tool:'asreview',access:'confirm'}, {tool:'unknown',access:'read'},
      {tool:'sigcurve',access:'write'}, {tool:'sigcurve'}
    ]) {
      const denied=await post(url,'/__bp/mcp/connect','page',args);
      await denied.body.cancel();
      assert.equal(denied.status,400,JSON.stringify(args));
      assert.ok(!existsSync(path),'无效连接请求不应创建 MCP 令牌');
    }
    const stream=await post(url,'/__bp/mcp/connect','page',{tool:'sigcurve',access:'read'});
    assert.equal(stream.status,200);
    const reader=stream.body.getReader();
    t.after(async()=>{await reader.cancel();await rm(path,{force:true});});
    const {connected}=JSON.parse(new TextDecoder().decode((await reader.read()).value));
    assert.ok(connected);
    const token=await readFile(path,'utf8');
    const list=await fetch(url+'/__bp/mcp/call',{method:'POST',
      headers:{'content-type':'application/json',authorization:'Bearer '+token},body:'{"op":"pages"}'});
    assert.deepEqual((await list.json()).pages,[{id:connected,tool:'sigcurve',access:'read'}]);
    const menu=fetch(url+'/__bp/mcp/call',{method:'POST',
      headers:{'content-type':'application/json',authorization:'Bearer '+token},
      body:JSON.stringify({op:'actions',tab:connected})});
    const job=JSON.parse(new TextDecoder().decode((await reader.read()).value));
    const actions=[{id:'tool:help'},{id:'open:cytocount'},{id:'open:asreview'}];
    await post(url,'/__bp/mcp/answer','page',{id:job.id,tab:connected,result:{actions}});
    assert.deepEqual((await (await menu).json()).actions,actions.slice(0,2));
  });
  await t.test('desktop launcher receives readiness and disconnecting IPC stops the child',async t=>{
    const proc=spawn(process.execPath,[join(import.meta.dirname,'server.mjs')],{
      env:{...process.env,PORT:'0',BP_WEB_ROOT:root},stdio:['ignore','pipe','inherit','ipc']
    });
    const exit=once(proc,'exit');
    t.after(async()=>{proc.kill();await exit;});
    const lines=createInterface({input:proc.stdout});
    const [line]=await once(lines,'line',{signal:AbortSignal.timeout(10000)});
    const ready=JSON.parse(line);
    assert.equal(ready.ready,true);
    assert.ok(ready.port>0);
    assert.deepEqual(await (await fetch('http://127.0.0.1:'+ready.port+'/__bp/health')).json(),health);
    const closed=once(proc,'exit',{signal:AbortSignal.timeout(5000)});
    proc.disconnect();
    assert.deepEqual(await closed,[0,null]);
  });
});

test('all installed pages in Chrome and local asset library',{skip:process.env.BP_DESKTOP_BROWSER!=='1'},async t=>{
  const {chromium}=await import('../../vendor/packages/sigcurve/node_modules/playwright/index.mjs');
  const url=await listen(t,process.env.BP_WEB_ROOT||resolve(import.meta.dirname,'../../dist/app'));
  const library=await fetch(url+'/__bp/library/search?q=heart');
  assert.equal(library.status,200);
  const {items}=await library.json();
  assert.ok(items.length);
  const asset=await fetch(url+'/__bp/library/asset/'+items[0].id);
  assert.equal(asset.status,200);
  assert.match(asset.headers.get('content-type'),/^image\//);
  assert.ok((await asset.arrayBuffer()).byteLength>0);
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const home=await browser.newPage();
  await home.goto(url);
  await home.locator('input[type=search],input[placeholder*="搜索"]').first().waitFor();
  assert.equal(await home.evaluate(()=>window.crossOriginIsolated),true);
  await home.close();
  for (const {id} of SHOWN) await t.test(id,async()=>{
    const page=await browser.newPage({serviceWorkers:'block',locale:'zh-CN',viewport:{width:1600,height:960}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if (r.status()>=400) errors.push(r.status()+' '+r.url());});
    await page.route('**/*',r=>{
      const dest=new URL(r.request().url());
      if (!dest.protocol.startsWith('http') || dest.origin===url) return r.continue();
      errors.push(dest.origin);
      return r.abort();
    });
    try {
      await page.goto(url+'/?tool='+id);
      assert.equal(await page.evaluate(()=>window.crossOriginIsolated),true);
      await page.locator('.ask form textarea').waitFor();
      await page.locator('.ask .say[aria-busy=false]').waitFor({state:'attached'});
      assert.ok((await page.locator('.ask .subject').textContent()).trim());
      assert.ok(await page.frameLocator('iframe:not([inert])').locator('body').evaluate(body=>
        window.crossOriginIsolated && body.innerText.trim().length>0));
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  });
});
