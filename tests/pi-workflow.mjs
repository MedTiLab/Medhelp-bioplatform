import {publicMenu} from '../app/pi/transport.mjs';
import {connectMcp} from './mcp-client.mjs';
// Browser drives only the user confirmation and native file chooser.
// On completion each scenario also checks the content of the actual download.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {SHOWN} from '../app/shared/tools.ts';

const groups={
  science:['sigcurve','flowcyto','pixelogy','figsmith','bondsmith'],
  images:['cytocount','scidigitizer','biosketcher','gelfigure','blotfigure'],
  research:['molstar','cytoscape'],
  editors:['pstash']
};
const order=Object.values(groups).flat();
assert.deepEqual([...order].sort(),SHOWN.map(t=>t.id).sort());
const ids=process.argv.length>2 ? process.argv.slice(2):order;
const mode=process.env.BP_WORKFLOW || 'fixture';
const fixture=await startPiFixture();
assert.ok(['fixture','mcp','live'].includes(mode));
const mcp=mode==='mcp'?await connectMcp(fixture.origin):null;
const browser=await chromium.launch({channel:'chrome'});
async function test(id){
  const group=Object.keys(groups).find(g=>groups[g].includes(id));
  assert.ok(group,id);
  const {cases}=await import('./workflow-'+group+'.mjs');
  const settings=mode==='live'?{...fixture.settings,model:process.env.BP_PI_MODEL,baseUrl:process.env.BP_PI_URL}:{...fixture.settings,mcp:!!mcp};
  const page=await browser.newPage({viewport:{width:1640,height:1060},locale:'zh-CN',serviceWorkers:'block',acceptDownloads:true});
  page.setDefaultTimeout(25000);
  const ask=page.locator('.ask'),f=page.frameLocator('iframe:not([inert])');
  const dir=resolve('test-results/workflows',mode,id), log=[],errors=[];
  await mkdir(dir,{recursive:true});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin===fixture.origin || !url.protocol.startsWith('http'))return r.continue();
    errors.push(url.origin);return r.abort();
  });
  await page.addInitScript(s=>{if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(s));},settings);
  async function shared(command,prompt){
    const panel=ask.locator('.bp-mcp-bar');
    await panel.waitFor();
    const pages=await mcp.call('list_pages');
    const tab=pages.pages?.find(t=>t.tool===id)?.id;
    assert.ok(tab,JSON.stringify(pages));
    const before=await mcp.call('read_page',{tab});
    assert.ok(before.page?.view?.stage,JSON.stringify(before));
    if(!command){log.push({read:before.page});return before.page;}
    const list=await mcp.call('list_actions',{tab});
    const action=/^(host|panel|open|option|tool):/.test(command)?command:'tool:'+command;
    assert.ok(list.actions?.some(a=>a.id===action),action+' 不可用');
    const confirmed=panel.getByRole('button',{name:'确认执行'});
    const call=mcp.call('run_action',{tab,revision:list.revision,action});
    const first=await Promise.race([call,confirmed.waitFor()]);
    assert.equal(first,undefined,JSON.stringify(first));
    await confirmed.click();
    const result=await call;
    assert.ok(!result.error,result.error);
    assert.ok(result.page);
    log.push({prompt,action,reply:result.message,after:result.page});
    console.log(id,prompt,action);
    return result.message;
  }
  async function submit(command,prompt){
    await f.locator('body').evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await ask.locator('.say[aria-busy=false]').waitFor({state:'attached'});
    if(mcp)return shared(command,prompt);
    const turn=ask.locator('.turn').nth(await ask.locator('.turn').count());
    const input=ask.locator('form textarea');
    await input.fill(mode==='live'?prompt:command?'执行 '+command:'当前状态');
    await ask.locator('form button:enabled').waitFor();
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===fixture.origin+'/__bp/pi',{timeout:75000}),input.press('Enter')
    ]);
    const result=await response.json(), req=response.request().postDataJSON();
    assert.ok(response.ok(),result.error);
    assert.equal(req.tool,id);
    if(!command){
      assert.equal(result.kind,'read');
      assert.deepEqual(result.page,req.page);
      log.push({read:result.page});
      return result.page;
    }
    const action=/^(host|panel|open|option|tool):/.test(command)?command:'tool:'+command;
    assert.ok(publicMenu(id,req.actions).some(a=>a.id===action),'外部 API 缺少固定命令 '+id+' '+action);
    assert.equal(result.id,action,JSON.stringify({prompt,expected:action,result,actions:req.actions.map(a=>a.id)}));
    const confirm=turn.getByRole('button',{name:'确认执行'});
    await confirm.click();
    await confirm.waitFor({state:'hidden',timeout:75000});
    const reply=await turn.innerText();
    assert.doesNotMatch(reply,/页面或可用操作已经变化|没有这个操作|操作未完成|暂时不能/);
    log.push({prompt,action,reply});
    console.log(id,prompt,action);
    return reply;
  }
  const run=(id,prompt)=>submit(id,prompt);
  const read=()=>submit(null,'读取当前页面状态');
  async function download(id,prompt){
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:90000}),run(id,prompt)]);
    const name=basename(d.suggestedFilename()),bytes=await (await d.createReadStream()).toArray().then(parts=>Buffer.concat(parts));
    assert.ok(bytes.length>0,name);
    await writeFile(resolve(dir,name),bytes);
    log.push({name,bytes:bytes.length});
    return {name,bytes};
  }
  let passed=false;
  try{
    await page.goto(fixture.origin+'/?tool='+id);
    await ask.locator('form textarea').waitFor();
    if(mcp)await ask.locator('.bp-mcp-bar').filter({hasText:'已连接'}).waitFor();
    await cases[id]({page,f,read,run,download});
    assert.ok(log.some(t=>t.bytes),'未核对文件');
    assert.deepEqual(errors,[]);
    passed=true;
    console.log(id,'通过',mode);
  }finally {
    await page.screenshot({path:resolve(dir,'result.png'),timeout:5000}).catch(()=>{});
    await writeFile(resolve(dir,'report.json'),JSON.stringify({id,mode,passed,log,errors},null,2));
    await page.close();
  }
}
const failed=[];
try {
  for (const id of ids){
    try{await test(id);}catch(e){failed.push(id);console.error(id,e);}
  }
  assert.deepEqual(failed,[]);
} finally {await mcp?.close();await browser.close();await fixture.close();}
