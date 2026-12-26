import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {openWorkspace} from './background.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';

const fixture=await startPiFixture();
let browser,client;
try{
  browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:[
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
  ]});
  const cdp=await browser.newBrowserCDPSession();
  const inspect=await openWorkspace(cdp,fixture.origin+'/?tool=cytocount',{...fixture.settings,access:'direct',mcp:true});
  client=await connectMcp(fixture.origin);
  let tab;
  for(let i=0;i<120&&!tab;i++){
    await sleep(100);
    tab=(await client.call('list_pages')).pages?.find(t=>t.tool==='cytocount')?.id;
  }
  assert.ok(tab);
  const before=await client.call('read_page',{tab});
  await cdp.send('Target.createTarget',{url:'about:blank'});
  for(let i=0;i<40&&!await inspect(()=>document.hidden);i++)await sleep(40);
  assert.equal(await inspect(()=>document.hidden),true);
  const receipt=await client.call('run_action',{tab,action:'tool:#loadDefaultDemoBtn',picture:false});
  assert.ok(!receipt.error,receipt.error);
  const after=await client.call('wait_for_page',{tab,after:before.revision,contains:'活细胞'});
  assert.ok(after.ready);
  const [hidden,count,prompts]=await inspect(()=>{
    const doc=document.querySelector('iframe:not([inert])').contentDocument;
    return [doc.hidden,doc.querySelector('#liveCount').innerText,window.approvals];
  });
  assert.ok(hidden&&Number(count)>0);
  assert.equal(prompts,0);
  assert.equal(after.page.facts[0].note,count);
  assert.deepEqual((await client.call('read_page',{tab})).page.facts,after.page.facts);
  console.log('后台计数回读与页面一致，活细胞数',count);
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
