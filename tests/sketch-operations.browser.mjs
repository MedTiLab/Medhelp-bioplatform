// Real stdio and a local Pi tool-selection fixture both edit the same Fabric canvas.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';

const question='请把三面板示意图的 Mechanism 改成 Response';
const fixture=await startPiFixture({respond({input}){
  if(input.text===question){
    const layer=input.page.details?.layers?.find(o=>o.text==='Mechanism');
    return {name:'sketch_edit',args:{id:layer?.id,text:'Response'}};
  }
}});
let browser,client;
const errors=[];
async function open(access){
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1580,height:1000},serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===fixture.origin)return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },{...fixture.settings,access,mcp:true});
  await page.goto(fixture.origin+'/?tool=biosketcher');
  await page.waitForFunction(()=>document.querySelector('iframe:not([inert])')?.contentWindow?.__ready);
  await page.locator('.bp-mcp-bar').filter({hasText:'已连接'}).waitFor();
  const {pages}=await client.call('list_pages');
  const tab=pages.find(p=>p.access===access&&p.tool==='biosketcher').id;
  const request=(name,args={})=>client.call(name,{tab,...args});
  async function run(name,args={}){
    const {revision}=await request('list_operations');
    return request('call_operation',{revision,name,args,picture:false});
  }
  return {page,request,run};
}
try{
  assert.notEqual(new URL(fixture.origin).port,'5281');
  browser=await chromium.launch({channel:'chrome'});
  client=await connectMcp(fixture.origin);
  const {page,request,run}=await open('direct');
  const list=await request('list_operations');
  assert.deepEqual(list.operations.map(o=>o.name).sort(),['sketch_diagram','sketch_draw','sketch_edit','sketch_icons','sketch_read','sketch_template']);
  const empty=await run('sketch_read');
  assert.equal(empty.total,0,JSON.stringify(empty.error));
  assert.ok(empty.templates.some(t=>t.id==='layout'));
  assert.ok((await run('sketch_template',{id:'https://example.invalid'})).error);
  const result=await run('sketch_template',{id:'layout'});
  assert.ok(!result.error,result.error);
  const original=result.layers.find(o=>o.text==='Mechanism');
  assert.ok(original.id);
  const shape=result.layers.find(o=>o.type==='rect');
  assert.ok((await run('sketch_edit',{id:shape.id,text:'x'})).error);
  assert.ok((await run('sketch_edit',{id:original.id,text:'x',x:result.width+1})).error);
  assert.ok((await run('sketch_edit',{id:original.id,src:'https://example.invalid'})).error);
  const read=async()=> (await run('sketch_read')).layers.find(o=>o.id===original.id);
  assert.deepEqual(await read(),original);
  const edit={id:original.id,text:'Trial results',x:1050,y:180};
  const updated=await run('sketch_edit',edit);
  assert.ok(!updated.error,updated.error);
  assert.deepEqual(await read(),{...original,...edit});
  const nativeText=()=>page.frameLocator('iframe:not([inert])').locator('body').evaluate((_,id)=>
    window.app.editor.canvas.getObjects().find(o=>o.uid===id)?.text,original.id);
  assert.equal(await nativeText(),edit.text);
  const {revision}=await request('list_actions');
  const undo=await request('run_action',{revision,action:'host:undo',picture:false});
  assert.ok(!undo.error,undo.error);
  assert.equal(await nativeText(),original.text);
  const input=page.locator('.ask form textarea');
  await input.fill(question);
  await input.press('Enter');
  await page.locator('.ask .chat-reply').last().waitFor();
  assert.match(await page.locator('.ask .turn').last().innerText(),/sketch_edit[\s\S]*已返回/);
  assert.equal(await nativeText(),'Response');
  assert.equal((await read()).text,'Response');
  await page.screenshot({path:'test-results/open-example/sketch-edit.png'});
  const restricted=await open('read');
  assert.equal((await restricted.run('sketch_read')).total,0);
  assert.match((await restricted.run('sketch_template',{id:'layout'})).error,/仅允许读取/);
  assert.match((await restricted.run('sketch_edit',edit)).error,/仅允许读取/);
  assert.deepEqual(errors,[]);
  console.log('BioSketcher · stdio 原生模板、读取、移动、改字和撤销，本机模拟 Pi 操作同一图层，参数及只读权限检查通过');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
