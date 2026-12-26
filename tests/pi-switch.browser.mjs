// Reuse a single Chrome tab (including the original iframe on return).
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture({respond({input}){
  if(input.text==='延迟回复')return {name:'request_action',args:{id:'tool:#loadDefaultDemoBtn'}};
}});
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage({locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },{...fixture.settings,access:'direct',mcp:false});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const ask=page.locator('.ask:visible'),input=ask.locator('textarea');
  const ready=()=>ask.locator('.say[aria-busy=false]').waitFor({state:'attached'});
  const send=async text=>{await ready();await input.fill(text);await input.press('Enter');};
  const open=id=>page.evaluate(tool=>window.bioplatform.open(tool),id);
  await page.goto(fixture.origin+'/?tool=cytocount');
  await send('延迟回复');
  for(let i=0;i<80&&!fixture.requests.length;i++)await page.waitForTimeout(25);
  assert.equal(fixture.requests[0]?.tool,'cytocount');
  await open('figsmith');
  await ready();
  assert.equal(await ask.locator('.turn').count(),0);
  await send('核对当前工作区');
  await ask.locator('.chat-reply').waitFor();
  const read=fixture.requests.at(-1);
  assert.equal(read.tool,'figsmith');
  assert.equal(read.history,undefined);
  assert.ok(!JSON.stringify(read).includes('loadDefaultDemoBtn'));
  await open('cytocount');
  await ready();
  await page.waitForTimeout(1000);
  const frame=page.frameLocator('iframe:not([inert])');
  assert.ok(await frame.locator('#exportMenuBtn').isDisabled(),'迟到的计数命令不得在返回后执行');
  assert.equal(await ask.locator('.chat-receipt').count(),0);
  assert.equal(await ask.getByText('核对当前工作区').count(),0);
  assert.deepEqual(errors,[]);
  console.log('切页中断、无 MCP 共享下的新页面请求、返回旧页后拒绝迟到的写操作通过。');
}finally{await browser.close();await fixture.close();}
