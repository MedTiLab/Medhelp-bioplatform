// Open a public image through Pixelogy's file picker and verify the native
// session, screen controls, raw measurements and original export handlers.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {preview} from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';

const server=await preview({configFile:false,root:resolve('app'),build:{outDir:resolve('dist/app')},
  preview:{host:'127.0.0.1',port:0,strictPort:true}});
const origin='http://127.0.0.1:'+server.httpServer.address().port;
let browser;
try {
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1580,height:1000},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(25000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(!url.protocol.startsWith('http')||url.origin===origin)return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(()=>{
    if(window!==top)return;
    let host;
    Object.defineProperty(window,'bioplatform',{
      get:()=>host,set(value){
        host=value;
        const attach=value.attach;
        host.attach=function(id,api){
          if(id==='pixelogy')window.imageApi=api;
          return attach.call(this,id,api);
        };
      },
    });
  });
  await page.goto(origin+'/?tool=pixelogy');
  const frame=page.frameLocator('iframe:not([inert])');
  const inspect=()=>page.evaluate(()=>window.imageApi.inspect());
  const invoke=(name,args={})=>page.evaluate(([name,args])=>window.imageApi.invoke('image_'+name,args),[name,args]);
  const operations=()=>page.evaluate(()=>window.imageApi.operations());
  const reject=async(name,args)=>{
    const before=await inspect();
    await assert.rejects(invoke(name,args));
    assert.deepEqual(await inspect(),before,'invalid '+name+' changed the image');
  };
  const picker=frame.locator('input[type=file][accept*=".ome.tiff"]');
  await picker.waitFor({state:'attached'});
  await page.waitForFunction(()=>window.imageApi);
  assert.deepEqual(await operations(),[]);
  await reject('measure',{});
  const file='nih_fluorescent_cells.tif',path=resolve('dist/app/pixelogy/samples',file);
  await picker.setInputFiles(path);
  await page.waitForFunction(name=>{
    const s=window.imageApi.inspect();
    return s.name===name&&!s.busy&&s.camera;
  },file);
  const start=await inspect();
  assert.deepEqual([start.width,start.height,start.channels.length],[512,512,3]);
  const offered=await operations();
  assert.ok(offered.some(op=>op.name==='image_roi'));
  for(const {inputSchema} of offered)assert.equal(inputSchema.additionalProperties,false);
  assert.doesNotMatch(JSON.stringify(start),/"(planes|pngDisplayAlpha|history|pixels|masks)":/);
  await reject('channel',{channel:0});
  await reject('channel',{channel:4});
  await reject('contrast',{min:200,max:30});
  await reject('contrast',{preset:'auto',max:80});
  await reject('contrast',{lut:'invalid'});
  await reject('contrast',{gamma:4});
  await reject('zoom',{mode:'percent'});
  await reject('measure',{roi:1});
  await reject('roi',{kind:'Rectangle',x:500,y:5,width:20,height:20});
  await reject('roi',{kind:'Line',x:1,y:2,width:0,height:0});
  await reject('wand',{x:-1,y:2});
  await reject('tool',{tool:'Wand',other:true});
  await reject('export',{format:'svg'});

  await invoke('channel',{channel:2,display:'solo'});
  const solo=await inspect();
  assert.equal(solo.channel,2);
  assert.deepEqual(solo.channels.map(c=>c.visible),[false,true,false]);
  assert.ok((await frame.locator('.channels > .active').innerText()).includes(solo.channels[1].name));
  await invoke('contrast',{min:10,max:210,gamma:1.4,lut:'viridis'});
  const {min,max,gamma,lut}= (await inspect()).channels[1];
  assert.deepEqual({min,max,gamma,lut},{min:10,max:210,gamma:1.4,lut:'viridis'});
  assert.deepEqual(await frame.locator('#contrast .bc-inline input').evaluateAll(nodes=>nodes.map(n=>Number(n.value))),[10,210,1.4]);
  await invoke('contrast',{preset:'auto'});
  await invoke('contrast',{preset:'reset'});
  assert.equal((await inspect()).channels[1].gamma,1);
  await invoke('channel',{channel:2,display:'all'});
  assert.ok((await inspect()).channels.every(c=>c.visible));
  console.log('真实 TIFF 的通道、显示参数和非法输入检查通过。');

  const box={kind:'Rectangle',x:90,y:124,width:23,height:31,name:'Area A'};
  const response=await invoke('roi',box);
  const {selectedRoi}=await inspect();
  assert.equal(selectedRoi.name,box.name);
  const raw=await sharp(path).extract({left:box.x,top:box.y,width:box.width,height:box.height}).extractChannel(1).raw().toBuffer();
  assert.equal(selectedRoi.measurement.n,box.width*box.height);
  assert.equal(selectedRoi.measurement.sum,raw.reduce((a,b)=>a+b,0));
  assert.equal(selectedRoi.measurement.mean,selectedRoi.measurement.sum/raw.length);
  assert.ok(response.text.includes(String(selectedRoi.measurement.mean)));
  await invoke('roi',{kind:'Line',x:130,y:112,width:-12,height:0});
  assert.equal((await inspect()).selectedRoi.measurement.n,13);
  await invoke('roi',{kind:'Oval',x:70,y:87,width:50,height:60});
  await invoke('wand',{x:40,y:31,tolerance:2.5,name:'Seed'});
  assert.equal((await inspect()).selectedRoi.kind,'Wand');
  await invoke('select_roi',{roi:1,name:'Area B',focus:true,visible:false,background:true});
  const picked=(await inspect()).selectedRoi;
  assert.equal(picked.name,'Area B');
  assert.equal(picked.visible,false);
  assert.equal(picked.background,true);
  await invoke('measure',{channel:2,roi:1});
  assert.deepEqual((await inspect()).selectedRoi.measurement,selectedRoi.measurement);
  await reject('measure',{whole:true,roi:1});
  const full=await invoke('measure',{whole:true});
  assert.ok(full.text.includes(String(start.width*start.height)));
  await invoke('remove_roi',{roi:4});
  assert.equal((await inspect()).roiCount,3);
  await page.evaluate(()=>window.imageApi.undo());
  await page.waitForFunction(()=>window.imageApi.inspect().roiCount===4);
  await invoke('tool',{tool:'Pan'});
  assert.equal((await inspect()).tool,'Pan');
  await invoke('zoom',{mode:'percent',percent:175});
  assert.equal((await inspect()).camera.zoom,1.75);
  await invoke('zoom',{mode:'out'});
  assert.ok((await inspect()).camera.zoom<1.75);
  await invoke('zoom',{mode:'native'});
  assert.equal((await inspect()).camera.zoom,1);
  await invoke('zoom',{mode:'roi',roi:1});
  assert.ok((await inspect()).camera.zoom>1);
  console.log('选区、连通区、测量、撤销和视口缩放通过。');
  for(const format of ['png','csv']){
    const download=page.waitForEvent('download');
    await invoke('export',{format});
    const item=await download;
    assert.ok(item.suggestedFilename().endsWith('.'+format));
    const bytes=await readFile(await item.path());
    if(format==='csv')assert.ok(bytes.toString().includes(file));
    else assert.equal((await sharp(bytes).metadata()).format,'png');
  }
  console.log('原版标注 PNG、定量 CSV 导出通过。');

  const phantom=await page.evaluate(()=>window.imageApi.actions().filter(a=>a.id.startsWith('Phantom|'))[2]);
  assert.ok(phantom);
  await page.evaluate(id=>window.imageApi.run(id),phantom.id);
  await page.waitForFunction(()=>{
    const s=window.imageApi.inspect();
    return s.layerCount>1&&!s.busy;
  });
  const stacked=await inspect();
  await reject('stack',{layer:stacked.layerCount+1});
  await reject('stack',{frame:stacked.frameCount+1});
  await invoke('stack',{layer:2,projection:'MIP'});
  const mip=await inspect();
  assert.deepEqual([mip.layer,mip.projection],[2,'MIP']);
  await invoke('stack',{layer:1});
  assert.equal((await inspect()).projection,'Slice');
  assert.deepEqual(errors,[]);
  console.log('内置模拟图像的 Z 层与投影切换通过。');
}finally{
  await browser?.close();
  await server.close();
}
