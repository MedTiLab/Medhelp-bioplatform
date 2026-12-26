// node tests/sketch-draw.browser.mjs
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';

const folder=resolve('test-results/sketch-draw');
const question='请用肝脏图标和两个带文字的方框画一张资料整理图。';
const diagram=icon=>({
  title:'Archive',width:960,height:360,background:'#ffffff',
  objects:[
    {id:'title',text:'Image archive',x:480,y:60,width:600,fontSize:32,bold:true},
    {id:'icon',icon,x:130,y:200,size:164},
    {id:'a',shape:'rect',x:430,y:200,width:208,height:104,fill:'#fae8d8',stroke:'#d48148',strokeWidth:3},
    {id:'b',shape:'rect',x:785,y:200,width:208,height:104,fill:'#e4f0ff',stroke:'#4272b3',strokeWidth:3},
    {id:'sample',text:'Image',x:430,y:200,width:160,fontSize:26,bold:true},
    {id:'archive',text:'Archive',x:785,y:200,width:160,fontSize:26,bold:true},
  ],
  connections:[{from:'icon',to:'a',head:'arrow',strokeWidth:4},{from:'a',to:'b',head:'arrow',strokeWidth:4}],
});
let icon,browser,client;
const errors=[];
const fixture=await startPiFixture({respond({input}){
  if(input.text===question)return {name:'sketch_draw',args:diagram(icon)};
}});
async function open(access){
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1580,height:1000},serviceWorkers:'block'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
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
  await mkdir(folder,{recursive:true});
  browser=await chromium.launch({channel:'chrome'});
  client=await connectMcp(fixture.origin);
  const {page,request,run}=await open('direct');
  const icons=await run('sketch_icons',{query:'liver',limit:5});
  assert.ok(!icons.error,icons.error);
  icon=icons.icons.find(item=>item.name.toLowerCase()==='liver').file;
  assert.equal(icon,'original/Anatomy/liver.svg');
  const original=await run('sketch_template',{id:'layout'});
  const created=await run('sketch_draw',diagram(icon));
  assert.ok(!created.error,created.error);
  assert.deepEqual(created.outside,[]);
  assert.equal(created.total,8);
  assert.equal(created.layers.filter(o=>o.type==='connector').length,2);
  assert.equal(created.layers.find(o=>o.id==='spec:icon').icon,icon);
  assert.deepEqual(created.layers,(await run('sketch_read')).layers);

  const actions=await request('list_actions');
  assert.ok(actions.actions.some(a=>a.id==='tool:export-svg'));
  const exported=await request('run_action',{revision:actions.revision,action:'tool:export-svg',folder,picture:false});
  assert.ok(exported.saved?.length,JSON.stringify(exported.error??exported.message));
  const svg=await readFile(exported.saved[0],'utf8');
  for(const text of ['Image archive','Image','Archive'])assert.ok(svg.includes(text));
  assert.match(svg,/viewBox="0 0 960 360"/);
  console.log('原生 SVG 已保存',exported.saved[0]);

  for(const invalid of [
    {objects:[{id:'x',icon:'https://example.invalid/file.svg'}]},
    {objects:[{id:'x',layer:'spec:icon'}]},
    {objects:[{id:'x',shape:'rect',src:'https://example.invalid'}]},
    {...diagram(icon),connections:[{from:'a',to:'missing'}]},
  ]){
    assert.ok((await run('sketch_draw',invalid)).error);
    assert.deepEqual((await run('sketch_read')).layers,created.layers);
  }
  // Inject a failure AFTER the native editor starts replacing objects.
  const body=page.frameLocator('iframe:not([inert])').locator('body');
  await body.evaluate(()=>{
    const editor=window.app.editor,add=editor.add;
    editor.add=function(...args){
      this.add=add;
      add.apply(this,args);
      throw Error('模拟写入中断');
    };
  });
  const interrupted=await run('sketch_draw',{title:'Incomplete',objects:[{id:'one',text:'Incomplete'}]});
  assert.match(interrupted.error,/模拟写入中断/);
  assert.deepEqual((await run('sketch_read')).layers.map(o=>o.id),created.layers.map(o=>o.id));
  const {revision}=await request('list_actions');
  const undo=await request('run_action',{revision,action:'host:undo',picture:false});
  assert.ok(!undo.error,undo.error);
  assert.deepEqual((await run('sketch_read')).layers.map(o=>o.id),original.layers.map(o=>o.id));
  const input=page.locator('.ask form textarea');
  await input.fill(question);
  await input.press('Enter');
  await page.locator('.ask .chat-reply').last().waitFor();
  assert.match(await page.locator('.ask .turn').last().innerText(),/sketch_draw[\s\S]*已返回/);
  const preview=page.locator('.ask .chat-preview');
  await preview.waitFor();
  const src=await preview.getAttribute('src');
  assert.match(src,/^data:image\/png;base64,/);
  await writeFile(resolve(folder,'preview.png'),Buffer.from(src.split(',')[1],'base64'));
  const completed=await run('sketch_read');
  assert.equal(completed.total,8);
  // Pause an uncached local SVG after the native compiler has started. Both
  // stop buttons and a permission downgrade must prevent a late replacement.
  for(const [source,organ] of [['stdio','nucleus'],['chat','mitochondrion'],['downgrade','lysosome']]){
    const file='original/Organelles/'+organ+'.svg';
    const spec={title:'Cancelled',objects:[{id:'delayed',icon:file}]};
    const url=fixture.origin+'/biosketcher/library/'+file;
    let release;
    const wait=new Promise(resolve=>{release=resolve;});
    await page.route(url,async route=>{
      if(route.request().resourceType()==='fetch')await wait;
      await route.continue();
    });
    const loading=page.waitForRequest(r=>r.url()===url&&r.resourceType()==='fetch');
    let pending;
    try{
      if(source!=='chat')pending=run('sketch_draw',spec);
      else{
        await input.fill('sketch_draw '+JSON.stringify(spec));
        await input.press('Enter');
      }
      await loading;
      if(source==='downgrade')await page.getByLabel('助手和本机 MCP 权限').selectOption('read');
      else await page.locator(source==='stdio'?'.bp-working button':'.ask .chat-stop').click();
    }finally{release();}
    if(pending)assert.match((await pending).error,/停止/);
    else await page.locator('.ask .turn').last().locator('.chat-reply').filter({hasText:'已停止'}).waitFor();
    await page.unroute(url);
    if(source==='downgrade'){
      await page.locator('.bp-mcp-bar').filter({hasText:'已连接 · 只读'}).waitFor();
      const ids=await body.evaluate(()=>window.app.editor.canvas.getObjects().map(o=>o.uid));
      assert.deepEqual(ids,completed.layers.map(o=>o.id));
    }else assert.deepEqual((await run('sketch_read')).layers,completed.layers);
  }
  console.log('本地图标延迟时，MCP 和助手点停止、切回只读均保留原图');
  await page.close();
  const restricted=await open('read');
  assert.ok((await restricted.run('sketch_icons',{query:'肝脏'})).icons.some(i=>i.file===icon));
  assert.match((await restricted.run('sketch_draw',diagram(icon))).error,/仅允许读取/);
  assert.deepEqual(errors,[]);
  console.log('BioSketcher 真实 stdio 绘图、外链拒绝、编译与写入失败保护、撤销、只读权限、本机模拟 Pi 和原生预览通过');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
