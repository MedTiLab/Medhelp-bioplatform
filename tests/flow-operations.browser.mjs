// Exercise the native FlowCyto store independently of the assistant's routing.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {preview} from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';

const server=await preview({configFile:false,root:resolve('app'),build:{outDir:resolve('dist/app')},
  preview:{host:'127.0.0.1',port:0,strictPort:true}});
const origin='http://127.0.0.1:'+server.httpServer.address().port;
let browser;
try {
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1580,height:1000},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if (!url.protocol.startsWith('http') || url.origin===origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(()=>{
    if (window!==top) return;
    let host;
    Object.defineProperty(window,'bioplatform',{
      get:()=>host,set(value) {
        host=value;
        const attach=value.attach;
        host.attach=function(id,api) {
          if (id==='flowcyto') window.flow=api;
          return attach.call(this,id,api);
        };
      }
    });
  });
  await page.goto(origin+'/?tool=flowcyto');
  const frame=page.frameLocator('iframe:not([inert])');
  await page.waitForFunction(()=>window.flow && !window.flow.inspect().busy);
  const inspect=()=>page.evaluate(()=>window.flow.inspect());
  const invoke=(name,args={})=>page.evaluate(([name,args])=>window.flow.invoke('flow_'+name,args),[name,args]);
  const operations=await page.evaluate(()=>window.flow.operations());
  assert.deepEqual(operations.map(o=>o.name).sort(),[
    'flow_add_gate','flow_apply_gates','flow_compensation','flow_export_figure',
    'flow_make_figure','flow_propose_gates','flow_select','flow_set_plot',
  ]);
  for (const {inputSchema} of operations) assert.equal(inputSchema.additionalProperties,false);
  const start=await inspect();
  assert.equal(start.samples[0].name,'Healthy Donor 1');
  assert.equal(start.rootCount,12000);
  assert.ok(start.channels.some(c=>c.name==='FSC-A' && c.range>0));
  assert.ok(start.gates.length && start.gates.every(g=>Number.isInteger(g.count)));
  assert.doesNotMatch(JSON.stringify(start),/"(columns|keywords|mask|filePath|eventKey|inverse)":/);
  const reject=async(name,args)=>{
    const before=await inspect();
    await assert.rejects(invoke(name,args));
    assert.deepEqual(await inspect(),before,name+' changed the workspace on invalid arguments');
  };
  await reject('select',{sample:start.samples.length});
  await reject('select',{sample:1,gateId:'missing'});
  await reject('set_plot',{x:'missing'});
  await reject('set_plot',{tx:{type:'linear',min:5,max:2}});
  await reject('set_plot',{type:'invalid'});
  await reject('apply_gates',{});
  await invoke('select',{sample:1});
  const second=await inspect();
  assert.equal(second.sampleIndex,1);
  assert.equal(second.gateId,'root');
  await invoke('select',{sample:0,gateId:start.gateId});
  assert.equal((await inspect()).gateId,start.gateId);
  await invoke('select',{gateId:'root'});
  await invoke('set_plot',{x:'FSC-A',y:'SSC-A',type:'contour',colormap:'plasma',tx:{type:'linear',min:0,max:250000}});
  const changed=await inspect();
  assert.equal(changed.plot.x,'FSC-A');
  assert.equal(changed.plot.y,'SSC-A');
  assert.equal(changed.plot.type,'contour');
  assert.equal(changed.plot.colormap,'plasma');
  assert.deepEqual(changed.plot.xRange,[0,250000]);
  assert.deepEqual(await frame.locator('.axisPair .channel select').evaluateAll(items=>items.map(i=>i.value)),['FSC-A','SSC-A']);
  console.log('页面读取、样本和群体切换、主图坐标及变换通过。');
  const rect={type:'rectangle',name:'Test box',xMin:0.1,xMax:0.8,yMin:0.1,yMax:0.9};
  await reject('add_gate',{...rect,xMin:-0.1});
  await reject('add_gate',{...rect,xMax:0.1});
  await reject('add_gate',{...rect,yMin:undefined});
  await reject('add_gate',{...rect,other:1});
  await reject('add_gate',{...rect,parentId:'missing'});
  await reject('add_gate',{name:'cross',type:'polygon',vertices:[[0,0],[1,1],[1,0],[0,1]]});
  await invoke('add_gate',rect);
  const box=await inspect(), parent=box.gates.find(g=>g.id===box.gateId);
  assert.equal(parent.name,rect.name);
  assert.equal(parent.parentId,'root');
  assert.equal(parent.xMin,rect.xMin);
  assert.ok(parent.count>0 && parent.count<box.rootCount);
  await frame.getByText(rect.name,{exact:true}).first().waitFor();
  await invoke('add_gate',{type:'range',name:'Test range',space:'raw',min:1,max:120000});
  const range=await inspect(), child=range.gates.find(g=>g.id===range.gateId);
  assert.equal(child.parentId,parent.id);
  assert.equal(child.coordinateSpace,'raw');
  assert.ok(child.count<=parent.count);
  await invoke('add_gate',{type:'polygon',name:'Test polygon',parentId:'root',x:'FSC-A',y:'SSC-A',vertices:[[0,0],[1,0],[0.4,0.8]]});
  await invoke('add_gate',{type:'ellipse',name:'Test ellipse',cx:0.5,cy:0.4,rx:0.3,ry:0.2,angleRad:0.2});
  const ellipse=await inspect();
  const selected=ellipse.gates.find(g=>g.id===ellipse.gateId);
  await invoke('add_gate',{type:'quadrant',name:'Test split',cx:0.5,cy:0.5});
  const split=await inspect(), quadrants=split.gates.filter(g=>g.parentId===selected.id);
  assert.equal(quadrants.length,4);
  assert.equal(quadrants.reduce((sum,g)=>sum+g.count,0),selected.count);
  console.log('矩形、区间、多边形、椭圆和四象限门通过。');
  await invoke('select',{gateId:'root'});
  await invoke('propose_gates');
  const proposals=await inspect();
  assert.equal(proposals.dialog,'ai');
  assert.ok(proposals.proposals.length);
  await frame.getByTestId('accept-proposals').waitFor();
  await reject('set_plot',{type:'dot'});
  await invoke('apply_gates');
  const applied=await inspect();
  assert.equal(applied.dialog,null);
  assert.ok(proposals.proposals.every(p=>applied.gates.some(g=>g.id===p.gate.id && Number.isInteger(g.count))));
  console.log('建议与应用通过。');
  const {channels,matrix}=start.compensation;
  assert.ok(start.compensation.enabled && start.compensation.appliedToSample);
  await reject('compensation',{enabled:true,channels,matrix:[[1]]});
  await reject('compensation',{enabled:true,channels:channels.slice(0,2),matrix:[[1,1],[1,1]]});
  await invoke('compensation',{enabled:false});
  const raw=await inspect();
  assert.equal(raw.compensation.enabled,false);
  assert.equal(raw.compensation.appliedToSample,false);
  await invoke('compensation',{enabled:true});
  const restored=await inspect();
  assert.deepEqual(restored.compensation.matrix,matrix);
  assert.deepEqual(restored.gates,applied.gates);
  const edited=structuredClone(matrix);
  edited[0][1]+=0.001;
  await invoke('compensation',{enabled:true,channels,matrix:edited});
  const corrected=await inspect();
  assert.deepEqual(corrected.compensation.matrix,edited);
  assert.ok(corrected.compensation.appliedToSample);
  console.log('禁用、启用与自定义补偿矩阵通过。');
  await invoke('make_figure',{mode:'pair',marker:'FSC-A'});
  const figure=await inspect();
  assert.equal(figure.layout.panels.length,2);
  await frame.getByTestId('export-svg').waitFor();
  const download=async action=>{
    const [file]=await Promise.all([page.waitForEvent('download'),action()]);
    return {name:file.suggestedFilename(),bytes:await readFile(await file.path())};
  };
  for (const format of ['svg','pdf','png']) {
    const assisted=await download(()=>invoke('export_figure',{format}));
    const native=await download(()=>frame.getByTestId('export-'+format).click());
    assert.equal(assisted.name,native.name);
    assert.ok(assisted.bytes.length && assisted.bytes.equals(native.bytes),format+' 导出内容不一致');
    console.log(assisted.name,assisted.bytes.length,'字节，与原生导出一致。');
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
