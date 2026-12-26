// Actual stdio client, preview bridge, user approvals and native FlowCyto UI.
// Use a disposable profile and the built-in demo. No model requests are needed.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';

const fixture=await startPiFixture();
let browser,client;
try {
  client=await connectMcp(fixture.origin);
  const {call}=client;
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1580,height:1000},serviceWorkers:'block'});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if (!url.protocol.startsWith('http') || url.origin===fixture.origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(settings=>{
    if (window===top) localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },{...fixture.settings,mode:'commands',model:'',mcp:true,access:'confirm',mcpAccess:'confirm'});
  await page.goto(fixture.origin+'/?tool=flowcyto');
  const frame=page.frameLocator('iframe:not([inert])');
  const bar=page.locator('.ask .bp-mcp-bar');
  const confirm=bar.getByRole('button',{name:'确认执行',exact:true});
  const plotType=frame.getByTestId('plot-type');
  const toggle=frame.getByTestId('comp-toggle');
  await bar.filter({hasText:'逐次确认'}).waitFor();
  await frame.locator('.sample.active').filter({hasText:'Healthy Donor 1'}).waitFor();
  const {pages}=await call('list_pages');
  const shared=pages?.find(p=>p.tool==='flowcyto');
  assert.equal(shared?.access,'confirm');
  const tab=shared.id;
  const read=()=>call('read_page',{tab});
  const listed=await call('list_operations',{tab});
  assert.ok(!listed.error,listed.error);
  for (const name of ['flow_set_plot','flow_select','flow_add_gate','flow_propose_gates','flow_apply_gates',
    'flow_compensation','flow_make_figure','flow_export_figure']) {
    const operation=listed.operations.find(o=>o.name===name);
    assert.equal(operation?.inputSchema?.type,'object',name);
  }
  const initial=await call('wait_for_page',{tab,contains:'Healthy Donor 1'});
  assert.ok(initial.ready);
  const details=initial.page.details;
  assert.ok(details.compensation.enabled && details.compensation.matrix.length);
  assert.ok(details.channels.some(c=>c.name==='FSC-A') && details.channels.some(c=>c.name==='SSC-A'));
  assert.equal(details.samples[details.sampleIndex].name,'Healthy Donor 1');
  assert.ok(details.gates.length && details.gates.every(g=>Number.isInteger(g.count)));
  assert.doesNotMatch(JSON.stringify(details),/"(columns|keywords|mask|filePath|eventKey)":/);
  const request=(name,args,revision)=>call('call_operation',{tab,name,args,revision});
  async function invoke(name,args,checkBefore) {
    const before=await read();
    const pending=request(name,args,before.revision);
    const early=await Promise.race([pending,confirm.waitFor()]);
    assert.equal(early,undefined,early?.error || '应先等待用户确认');
    assert.ok((await bar.innerText()).includes(name));
    if (checkBefore) await checkBefore();
    await confirm.click();
    const done=await pending;
    assert.ok(!done.error,done.error);
    const after=await read();
    assert.deepEqual(done.page.details,after.page.details);
    return after.page.details;
  }
  const args={x:'FSC-A',y:'SSC-A',type:'contour',colormap:'plasma'};
  const plot=await invoke('flow_set_plot',args,async()=>{
    assert.equal(await plotType.inputValue(),details.plot.type);
    assert.match(await bar.innerText(),/FSC-A/);
  });
  assert.equal(plot.plot.type,'contour');
  assert.equal(await plotType.inputValue(),'contour');
  assert.equal(await frame.getByTestId('lut-select').inputValue(),'plasma');
  assert.deepEqual(await frame.locator('.axisPair .channel select').evaluateAll(els=>els.map(e=>e.value)),['FSC-A','SSC-A']);
  // An edit made in the actual tool invalidates a previously read operation.
  const old=await read(), disable={enabled:false};
  const pending=request('flow_compensation',disable,old.revision);
  await confirm.waitFor();
  await plotType.selectOption('density');
  await page.waitForFunction(()=>document.querySelector('iframe:not([inert])')?.contentDocument?.querySelector('[data-testid=plot-type]')?.value==='density');
  assert.equal((await read()).page.details.plot.type,'density');
  await confirm.click();
  assert.match((await pending).error,/变化/);
  assert.match((await request('flow_compensation',disable,old.revision)).error,/变化/);
  assert.ok(await toggle.isChecked());
  const raw=await invoke('flow_compensation',disable,async()=>assert.ok(await toggle.isChecked()));
  assert.ok(!raw.compensation.enabled && !raw.compensation.appliedToSample);
  assert.ok(!await toggle.isChecked());
  const restored=await invoke('flow_compensation',{enabled:true});
  assert.deepEqual(restored.compensation.matrix,details.compensation.matrix);
  assert.ok(await toggle.isChecked());
  const gate={type:'rectangle',name:'MCP box',parentId:'root',x:'FSC-A',y:'SSC-A',xMin:0.1,xMax:0.8,yMin:0.1,yMax:0.9};
  const row=frame.locator('.population.active').filter({hasText:gate.name});
  const after=await invoke('flow_add_gate',gate,async()=>assert.equal(await row.count(),0));
  await row.waitFor();
  const added=after.gates.find(g=>g.id===after.gateId);
  assert.equal(after.gates.length,details.gates.length+1);
  assert.equal(added.name,gate.name);
  assert.equal(added.parentId,'root');
  assert.equal(added.xMin,gate.xMin);
  assert.equal(added.yMax,gate.yMax);
  assert.ok(added.count>0 && added.count<after.rootCount);
  assert.ok((await row.getAttribute('title')).includes(added.count.toLocaleString('en-US')));
  assert.deepEqual(fixture.requests,[]);
  assert.deepEqual(errors,[]);
  console.log('流式 MCP stdio 已验证操作清单、状态、主图、补偿、加门、事件数和过期拒绝。');
} finally {
  await browser?.close();
  await client?.close();
  await fixture.close();
}
