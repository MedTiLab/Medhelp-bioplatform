// node tests/open-example.browser.mjs — no model, network provider or personal profile.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const question='你能打开样例给我看吗';
const pictures='test-results/open-example';
const fixture=await startPiFixture();
let browser;

async function isolated(access,run){
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1580,height:1000},serviceWorkers:'block'});
  const errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===fixture.origin&&!url.pathname.startsWith('/__bp/pi'))return route.continue();
    errors.push(url.origin+url.pathname);
    return route.abort();
  });
  await page.addInitScript(access=>{
    if(window!==top)return;
    localStorage.setItem('bioplatform:agent',JSON.stringify({
      mode:'pi',provider:'deepseek',api:'openai-completions',baseUrl:'https://api.deepseek.com/v1',
      model:'deepseek-v4-flash',mcp:true,access
    }));
    window.sawConfirmation=false;
    new MutationObserver(()=>{
      if(document.querySelector('.bp-confirm'))window.sawConfirmation=true;
    }).observe(document,{subtree:true,childList:true});
  },access);
  try{
    await run(page);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>window.sawConfirmation),access==='confirm');
  }catch(error){
    console.error(errors,await page.locator('.ask').allInnerTexts());
    await page.screenshot({path:pictures+'/failure.png'});
    throw error;
  }finally{await page.close();}
}

const frame=page=>page.frameLocator('iframe:not([inert])');
const ready=page=>page.waitForFunction(()=>document.querySelector('iframe:not([inert])')?.contentWindow?.__ready);
const layers=page=>frame(page).locator('body').evaluate(()=>
  window.app.editor.canvas.getObjects().map(o=>o.text||o.type));

async function checkCell(page){
  assert.equal(await frame(page).locator('#docTitle').inputValue(),'Cell anatomy');
  const items=await layers(page);
  for(const text of ['Eukaryotic cell','Nucleus','Mitochondrion','Plasma membrane'])assert.ok(items.includes(text),text);
  await page.locator('.ask .facts li').filter({hasText:'图层'+items.length}).waitFor();
  return items.length;
}

async function exercise(access){
  await isolated(access,async page=>{
    const ask=page.locator('.ask'), input=ask.locator('form textarea');
    const mode=access==='confirm'?'逐次确认':'直接操作';
    async function send(text){
      await ask.locator('.mode').filter({hasText:'deepseek-v4-flash'}).waitFor();
      assert.equal(await ask.locator('.mode select').inputValue(),access);
      await ask.locator('.bp-mcp-bar').filter({hasText:'已连接 · '+mode}).waitFor();
      await ask.locator('.say[aria-busy=false]').waitFor({state:'attached'});
      const receipts=ask.locator('.chat-receipt'),next=receipts.nth(await receipts.count());
      await input.fill(text);
      await input.press('Enter');
      if(access==='confirm')await ask.getByRole('button',{name:'确认执行',exact:true}).click();
      if(text==='打开示意图'){
        await page.waitForURL('**/?tool=biosketcher');
        await ask.locator('textarea[aria-label*="BioSketcher"]').waitFor();
        assert.equal(await receipts.count(),0);
        return;
      }
      await next.locator('summary').waitFor();
      assert.match(await next.innerText(),/已返回/);
      await ask.locator('.chat-stop').waitFor({state:'hidden'});
    }
    await page.goto(fixture.origin+'/?tool=pixelogy');
    await send(question);
    await frame(page).locator('canvas.sensor').waitFor();
    await ask.locator('.subject').filter({hasText:'蛋白凝胶梯度稀释（NIH）'}).waitFor();
    await ask.locator('.facts').filter({hasText:'参照泳道'}).waitFor();
    await page.screenshot({path:pictures+'/pixelogy-'+access+'.png'});
    await send('打开示意图');
    await page.waitForURL('**/?tool=biosketcher');
    await ready(page);
    assert.deepEqual(await layers(page),[]);
    await send(question);
    const count=await checkCell(page);
    await page.screenshot({path:pictures+'/biosketcher-'+access+'.png'});
    await send('把“Nucleus”改成“细胞核”');
    assert.ok((await layers(page)).includes('细胞核'));
    await send('把“细胞核”改成“Nucleus”');
    assert.ok((await layers(page)).includes('Nucleus'));
    console.log(mode,'Pixelogy 样例、切换示意图、打开细胞样例通过，图层数',count);
  });
}

async function exampleLink(page){
  await page.goto(fixture.origin+'/?tool=biosketcher&example=cell');
  await ready(page);
  await checkCell(page);
  await page.screenshot({path:pictures+'/link.png'});
  const body=frame(page).locator('body');
  await body.evaluate(()=>window.app.loadTemplate('layout'));
  const drawing=await layers(page);
  assert.ok(drawing.length>0);
  // Wait for the editor's own autosave, then repeat the exact same link.
  assert.ok(await body.evaluate(async()=>{
    const {idbGet}=await import('./js/export.js');
    for(let i=0;i<100;i++){
      if((await idbGet('autosave'))?.title==='Three-panel layout')return true;
      await new Promise(done=>setTimeout(done,100));
    }
    return false;
  }));
  await page.goto(fixture.origin+'/?tool=biosketcher&example=cell');
  await ready(page);
  assert.equal(await frame(page).locator('#docTitle').inputValue(),'Three-panel layout');
  assert.deepEqual(await layers(page),drawing);
  console.log('样例链接在空画板加载，并保留已有画板');
}

async function readOnly(page){
  await page.goto(fixture.origin+'/?tool=biosketcher');
  await ready(page);
  const input=page.locator('.ask form textarea');
  await input.fill(question);
  await input.press('Enter');
  await page.locator('.ask .chat-reply').filter({hasText:'当前为只读模式'}).waitFor();
  assert.deepEqual(await layers(page),[]);
  assert.equal(await page.locator('.chat-receipt').count(),0);
  console.log('只读模式下拒绝打开样例，画板未改变');
}

try{
  assert.notEqual(new URL(fixture.origin).port,'5281');
  browser=await chromium.launch({channel:'chrome'});
  for(const access of ['confirm','direct'])await exercise(access);
  await isolated('read',readOnly);
  await isolated('direct',exampleLink);
  assert.equal(fixture.requests.length,0);
}finally{
  await browser?.close();
  await fixture.close();
}
