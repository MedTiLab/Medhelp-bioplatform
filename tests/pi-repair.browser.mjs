// A simulated provider first omits the required drawing, then returns one
// valid tool call. Only the user's click can modify the real BioSketcher canvas.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const text='请从零绘制一张示意图，左侧写 Start，右侧写 Done，用一支箭头从左连到右。';
const spec={title:'Stages',width:720,height:320,
  objects:[{id:'a',text:'Start',x:140,y:160,width:140,fontSize:28},{id:'b',text:'Done',x:580,y:160,width:140,fontSize:28}],
  connections:[{from:'a',to:'b',head:'arrow',stroke:'#103658'}]};
const fixture=await startPiFixture({respond({input,payload}){
  if(input.history?.at(-1)?.text.startsWith('sketch_draw'))return {name:'sketch_read',args:{}};
  const corrected=payload.messages[0].content.includes('参数未通过校验');
  return {name:'sketch_draw',args:corrected?{...spec,continueTask:true}:{title:'Invalid'}};
}});
let browser;
try{
  assert.notEqual(new URL(fixture.origin).port,'5281');
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1500,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===fixture.origin)return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },fixture.settings);
  await page.goto(fixture.origin+'/?tool=biosketcher');
  await page.waitForFunction(()=>document.querySelector('iframe:not([inert])')?.contentWindow?.__ready);
  const board=()=>page.frameLocator('iframe:not([inert])').locator('body').evaluate(()=>
    window.app.editor.canvas.getObjects().map(o=>({id:o.uid,text:o.text,type:o.type})));
  const initial=await board();
  const chat=page.locator('.ask');
  const input=chat.locator('form textarea');
  await input.fill(text);
  const response=page.waitForResponse(r=>r.url()===fixture.origin+'/__bp/pi');
  await input.press('Enter');
  const proposal=await (await response).json();
  assert.equal(proposal.name,'sketch_draw',JSON.stringify(proposal));
  assert.equal(proposal.repaired,true);
  assert.deepEqual(proposal.args,spec);
  assert.equal(fixture.requests.length,2);
  assert.deepEqual(fixture.requests[0],fixture.requests[1]);
  assert.deepEqual(await board(),initial);
  await chat.getByRole('button',{name:'确认执行',exact:true}).click();
  const receipts=chat.locator('.chat-receipt summary');
  await receipts.filter({hasText:'sketch_read'}).filter({hasText:'已返回'}).waitFor();
  assert.equal(await receipts.count(),2);
  assert.equal(fixture.requests.length,3);
  assert.deepEqual(fixture.requests[2].page.details.layers.filter(l=>l.text).map(l=>l.text),['Start','Done']);
  const result=await board();
  assert.equal(result.length,3);
  assert.deepEqual(result.filter(o=>o.text).map(o=>o.text),['Start','Done']);
  assert.deepEqual(errors,[]);
  console.log('Pi 首次绘图参数无效，纠正后保持逐次确认。确认后原生画板生成两个文字图层及一条连线，读取结果通过。');
} finally {
  await browser?.close();
  await fixture.close();
}
