import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
let browser,client;
try{
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1580,height:1000},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(settings=>localStorage.setItem('bioplatform:agent',JSON.stringify(settings)),
    {...fixture.settings,access:'confirm',mcpAccess:'confirm',mcp:true});
  await page.goto(fixture.origin+'/?tool=pixelogy');
  const frame=page.frameLocator('iframe:not([inert])');
  const bar=page.locator('.bp-mcp-bar');
  await bar.filter({hasText:'已连接'}).waitFor();
  const file='nih_fluorescent_cells.tif';
  await frame.locator('input[type=file][accept*=".ome.tiff"]').setInputFiles(resolve('dist/app/pixelogy/samples',file));
  client=await connectMcp(fixture.origin);
  const {call}=client;
  const tab=(await call('list_pages')).pages.find(p=>p.tool==='pixelogy').id;
  const start=await call('wait_for_page',{tab,contains:file,timeoutSeconds:25});
  assert.ok(start.ready,start.error);
  assert.equal(start.page.details.name,file);
  assert.equal(start.page.details.channels.length,3);
  const methods=await call('list_operations',{tab});
  assert.ok(methods.operations.some(t=>t.name==='image_contrast'&&t.inputSchema.properties.gamma));
  async function invoke(name,args){
    const {revision}=await call('read_page',{tab});
    const response=call('call_operation',{tab,revision,name,args});
    await bar.getByText(new RegExp(name)).first().waitFor();
    await bar.getByRole('button',{name:'确认执行'}).click();
    const result=await response;
    assert.ok(!result.error,result.error);
    const fresh=await call('read_page',{tab});
    assert.deepEqual(result.page.details,fresh.page.details);
    return result;
  }
  const solo=await invoke('image_channel',{channel:2,display:'solo'});
  assert.deepEqual(solo.page.details.channels.map(c=>c.visible),[false,true,false]);
  const stale=await call('call_operation',{tab,revision:methods.revision,name:'image_contrast',args:{gamma:1.6}});
  assert.match(stale.error,/变化/);
  const change=await invoke('image_contrast',{gamma:1.2,min:15,max:220});
  assert.equal(change.page.details.channels[1].gamma,1.2);
  const area=await invoke('image_roi',{kind:'Rectangle',name:'ROI A',x:100,y:120,width:50,height:70});
  assert.equal(area.page.details.selectedRoi.measurement.n,3500);
  const read=await invoke('image_measure',{roi:1});
  assert.ok(read.message.includes(String(area.page.details.selectedRoi.measurement.mean)));
  assert.deepEqual(errors,[]);
  console.log('MCP stdio 读取 NIH 图像、调整通道和对比度、新建选区、测量、逐次确认、过期参数拒绝和回读通过。');
}finally{
  await client?.close();await browser?.close();await fixture.close();
}
