import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
const fixture=await startPiFixture();
let browser;
try{
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({locale:'zh-CN'});
  page.setDefaultTimeout(15000);
  const ask=page.locator('.ask'),input=ask.locator('form textarea');
  const settings=async access=>{
    await ask.locator('button[title=助手设置]').click();
    await page.getByLabel('操作权限').selectOption(access);
    await page.getByRole('button',{name:'保存设置'}).click();
  };
  const send=async text=>{
    await input.fill(text);
    await input.press('Enter');
  };
  const done=async name=>{
    await ask.locator('.chat-receipt summary').filter({hasText:name}).filter({hasText:'已返回'}).last().waitFor();
    await ask.locator('.chat-stop').waitFor({state:'detached'});
  };
  try{
    await page.goto(fixture.origin+'/?tool=sigcurve');
    await settings('direct');
    await send('Arm A,Arm B\n1,5\n2,7\n3,8\n4,12\n5,13，然后做 Welch t 检验');
    await done('stats_analyze');
    assert.equal(await ask.locator('.chat-receipt').count(),2);
    await page.frameLocator('iframe:not([inert])').getByTestId('analysis-view').filter({hasText:/Welch/}).waitFor();
    await page.goto(fixture.origin+'/?tool=figsmith');
    await ask.locator('.mode').filter({hasText:'直接操作'}).waitFor();
    await send('画双面板流程图\nCollect：Read → Save\nAnalyze：Select → Plot');
    await done('figure_draw');
    await page.waitForFunction(()=>document.querySelector('.chat-preview')?.naturalWidth>100);
    const nodes=()=>page.frameLocator('iframe:not([inert])').locator('body').evaluate(()=>window.__figsmith.doc().nodes);
    const before=await nodes();
    assert.equal(Object.values(before).filter(n=>n.type==='connector').length,2);
    await send('/page_operate {"steps":[{"do":"wait","seconds":25},{"do":"press","key":"Delete"}]}');
    await ask.getByText(/正在调用 .*page_operate/).waitFor();
    await ask.locator('.chat-stop').click();
    await ask.getByText(/已停止/).last().waitFor({timeout:5000});
    await settings('read');
    await send('/figure_draw {"add":[{"type":"rect","x":3,"y":4}]}');
    await ask.locator('.turn').last().filter({hasText:/只读/}).waitFor();
    await send('当前页面截图');
    await done('page_picture');
    assert.deepEqual(await nodes(),before);
    assert.deepEqual(fixture.requests,[]);
    console.log('无模型，选择直接操作一次后跨页有效。CSV、Welch、流程图、停止、只读拦截和截图通过。');
  }catch(e){console.error((await ask.innerText()).slice(-1200));throw e;}
}finally{await browser?.close();await fixture.close();}
