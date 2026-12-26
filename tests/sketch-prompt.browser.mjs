// Replay an ordinary request against the actual BioSketcher editor. Local model fixture, no
// third-party requests, manual actions or hand-picked template buttons.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';

const dir=resolve('test-results/diagram');
const plan={
  title:'植物水分运输',stages:['根部吸水|水分进入根系|root','木质部运输|水分沿导管上升|plant stem','叶片蒸腾|水分经气孔散失|leaf'],
  mechanisms:['水分蒸发|产生蒸腾拉力|水分向上运输'],note:'示意图，非定量数据。'
};
const fixture=await startPiFixture({respond:()=>({name:'sketch_diagram',args:plan})});
const client=await connectMcp(fixture.origin);
let browser;
try{
  await mkdir(dir,{recursive:true});
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1660,height:1010},serviceWorkers:'block'});
  const errors=[];
  page.setDefaultTimeout(12500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin===fixture.origin)return r.continue();
    errors.push(url.pathname);return r.abort();
  });
  await page.addInitScript(settings=>{
    if(window!==top)return;
    localStorage.setItem('bioplatform:agent',JSON.stringify({...settings,mcp:true,access:'direct'}));
    window.confirmations=0;
    new MutationObserver(()=>{if(document.querySelector('.bp-confirm'))window.confirmations++;}).observe(document,{subtree:true,childList:true});
  },fixture.settings);
  await page.goto(fixture.origin+'/?tool=biosketcher&example=cell');
  const ask=page.locator('.ask');
  await ask.locator('.facts li').filter({hasText:'图层21'}).waitFor();
  await ask.locator('.bp-mcp-bar').filter({hasText:'已连接 · 直接操作'}).waitFor();
  const {id:tab}=(await client.call('list_pages')).pages.find(p=>p.tool==='biosketcher');
  const read=()=>client.call('read_page',{tab});
  const send=async (text,tool='sketch_diagram')=>{
    const area=ask.locator('textarea'),turns=ask.locator('.turn'),next=turns.nth(await turns.count());
    await area.fill(text);await area.press('Enter');
    await next.locator('.chat-reply').waitFor();
    await ask.locator('.chat-stop').waitFor({state:'detached'});
    const log=await next.innerText();
    assert.ok(log.includes(tool)&&log.includes('已返回'),log.slice(-400));
    assert.doesNotMatch(log,/page_operate/);
    return next;
  };
  const original='给我做一个植物水分运输的机制图。';
  const turn=await send(original);
  const {page:state,revision}=await read();
  assert.deepEqual(fixture.requests,[{text:original}]);
  assert.deepEqual(fixture.payloads[0].tools.map(t=>t.function.name),['sketch_diagram']);
  const {layers,total}=state.details;
  assert.equal(layers.filter(l=>l.type==='connector').length,4);
  for(const text of ['植物水分运输','根部吸水','木质部运输','叶片蒸腾','产生蒸腾拉力'])assert.ok(layers.some(l=>l.text===text),text);
  const receipt=JSON.parse(await turn.locator('.chat-receipt pre').last().textContent());
  assert.deepEqual(receipt.outside,[]);
  const preview=await turn.locator('.chat-preview').getAttribute('src');
  await writeFile(dir+'/diagram.png',Buffer.from(preview.split(',')[1],'base64'));

  await page.screenshot({path:dir+'/editor.png'});
  console.log('原句绘图通过',total,'图层，出界',receipt.outside.length);
  const exported=await client.call('run_action',{tab,action:'tool:export-svg',folder:dir,revision,picture:false});
  assert.ok(exported.saved?.[0],exported.error??JSON.stringify(exported).slice(0,300));
  await copyFile(exported.saved[0],dir+'/diagram.svg');
  const svg=await readFile(dir+'/diagram.svg','utf8');
  for(const t of ['根部吸水','木质部运输','叶片蒸腾'])assert.ok(svg.includes(t),t);
  await send('画流程图：收集 → 测量 → 分析 → 导出','sketch_draw');
  const next=await read();
  assert.deepEqual(next.page.details.layers.filter(o=>o.text).map(o=>o.text),['收集','测量','分析','导出']);
  assert.equal(next.page.details.layers.filter(o=>o.type==='connector').length,3);
  assert.equal(fixture.requests.length,1);
  const long='检查记录是否完整并把符合条件的测量结果导入后续分析表格';
  await send('画流程图：'+long+' → 汇总','sketch_draw');
  const wrapped=await read();
  const wrappedLayer=wrapped.page.details.layers.find(o=>o.text?.replace(/\s/g,'')===long);
  assert.ok(wrappedLayer?.text.includes('\n'));
  await send('把“'+long+'”改为“核对”','sketch_edit');
  assert.ok((await read()).page.details.layers.some(o=>o.id===wrappedLayer.id&&o.text==='核对'));
  assert.equal(fixture.requests.length,1);
  assert.equal(await page.evaluate(()=>window.confirmations),0);
  assert.deepEqual(errors,[]);
  console.log('原生 SVG、任意四步流程、零确认、本机模拟模型通过');
}finally{
  await browser?.close();
  await client.close();
  await fixture.close();
}
