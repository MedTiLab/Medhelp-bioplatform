// BP_BASE=https://medtilab.github.io/Medhelp-bioplatform/ node tests/pages.browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';

const base=new URL(process.env.BP_BASE??'http://127.0.0.1:5283/');
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:940}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  page.on('request',r=>{
    if(/^https?:/.test(r.url())&&(!r.url().startsWith(base.href)||r.method()!=='GET'||r.url().includes('/__bp/')))errors.push(r.url());
  });
  page.setDefaultTimeout(30000);
  await page.goto(base.href,{waitUntil:'domcontentloaded'});
  const open=async id=>{
    await page.locator('[data-tool="'+id+'"]').click();
    await page.waitForURL(base.href+'?tool='+id);
    await page.locator('iframe:not([inert])[data-loaded]').waitFor();
  };
  const back=()=>page.locator('.bp-return').click();
  const frame=page.frameLocator('iframe:not([inert])');
  await page.locator('.bp-open').first().waitFor();
  assert.equal(await page.locator('.bp-open').count(),4);
  assert.equal(await page.locator('.bp-configure').count(),0);
  assert.equal(await page.locator('.bp-foot a[href*="licenses"]').evaluate(a=>a.href),base.href+'licenses/');

  await open('cytocount');
  await frame.locator('#exportMenuBtn:enabled').waitFor();
  await frame.locator('[data-dilution="5"]').click();
  assert.equal(await frame.locator('#dilutionInput').inputValue(),'5');
  await page.locator('.ask textarea').fill('当前结果');
  await page.locator('.ask textarea').press('Enter');
  await page.locator('.turn').filter({hasText:'活细胞'}).waitFor();
  await frame.locator('#exportMenuBtn').click();
  const download=page.waitForEvent('download');
  await frame.locator('[data-export=png]').click();
  const file=await download;
  const bytes=await fs.readFile(await file.path());
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const size=await page.evaluate(async data=>{
    const img=new Image();
    img.src='data:image/png;base64,'+data;
    await img.decode();
    return [img.naturalWidth,img.naturalHeight];
  },bytes.toString('base64'));
  assert.ok(size.every(n=>n>100));
  console.log('计数、助手、标注图 PNG',size);
  await back();
  await open('scidigitizer');
  await frame.locator('[data-color-suggestion]:enabled').first().waitFor({state:'attached'});
  await page.locator('.ask .mode select').selectOption('direct');
  await page.locator('.ask .mode').getByText('本页操作').click();
  await page.locator('.bp-options button').filter({hasText:'自动追踪第 1 条候选曲线'}).click();
  await frame.locator('#metric-points').filter({hasText:'100'}).waitFor({state:'attached'});
  console.log('取数已生成数据点');
  await back();
  await open('gelfigure');
  await page.locator('.ask').getByText(/demo_gel/).first().waitFor();
  const lanes=frame.locator('#laneNumbers');
  const was=await lanes.isChecked();
  await lanes.evaluate(el=>el.click());
  assert.notEqual(await lanes.isChecked(),was);
  console.log('凝胶图已切换编号');
  await back();
  await open('blotfigure');
  await frame.locator('#tourOk').click();
  await frame.locator('#galleryDone').click();
  await frame.locator('#next2').waitFor();
  console.log('印迹图已确认分组');
  await back();
  await open('cytocount');
  assert.equal(await frame.locator('#dilutionInput').inputValue(),'5');
  await back();
  await page.setViewportSize({width:390,height:844});
  await page.goto(base.href+'?tool=cytocount');
  await frame.locator('#exportMenuBtn:enabled').waitFor({state:'attached'});
  assert.equal(await page.locator('.ask').isVisible(),false);
  await back();
  await page.locator('.bp-open').first().waitFor();
  assert.equal(await page.locator('.bp-catalog').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  assert.deepEqual(errors,[]);
  console.log('返回后保留修改、窄屏直达链接、请求范围检查通过');
} finally {
  await browser.close();
}
