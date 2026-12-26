// No model. Use an independent stdio client and compare each receipt with the native editor.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
let browser,client;
try {
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1512,height:950},locale:'zh-CN',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({...settings,mcp:true,mcpAccess:'confirm'}));
  },fixture.settings);
  await page.goto(fixture.origin+'/?tool=sigcurve');
  const frame=page.frameLocator('iframe:not([inert])'), bar=page.locator('.ask .bp-mcp-bar');
  await bar.filter({hasText:'逐次确认'}).waitFor();
  client=await connectMcp(fixture.origin);
  const {call}=client;
  const shared=(await call('list_pages')).pages.find(p=>p.tool==='sigcurve');
  assert.equal(shared.access,'confirm');
  const tab=shared.id;
  const read=async()=>{
    const data=await call('read_page',{tab});
    assert.ok(!data.error,data.error);
    return data;
  };
  const catalogue=await call('list_operations',{tab});
  assert.ok(!catalogue.error,catalogue.error);
  const methods=catalogue.operations.find(op=>op.name==='stats_analyze').inputSchema.properties.method.enum;
  assert.ok(methods.includes('welch_t'));
  const payload=(revision,name,args)=>({tab,revision,name:'stats_'+name,args});
  async function run(name,args={},accept=true) {
    const {revision}=await read();
    const pending=call('call_operation',payload(revision,name,args));
    const control=bar.getByRole('button',{name:accept?'确认执行':'取消',exact:true});
    await Promise.race([control.waitFor(),pending.then(data=>{throw Error('确认前已收到回执 '+JSON.stringify(data).slice(0,320));})]);
    assert.ok((await bar.innerText()).includes('stats_'+name));
    await control.click();
    const receipt=await pending;
    if(!accept){assert.match(receipt.error,/取消/);return;}
    assert.ok(!receipt.error,receipt.error);
    const {page:{details}}=await read();
    assert.deepEqual(receipt.page.details,details);
    return {details,message:receipt.message};
  }
  const data={name:'Study Δ',columns:['Arm A','Arm B'],rows:[[1,5],[2,7],[3,8],[4,12]]};
  const initial=await read();
  assert.equal(initial.page.details.table.kind,'xy');
  const table=await run('create_table',data);
  await frame.getByTestId('data-grid').filter({hasText:'Arm B'}).waitFor();
  assert.equal(table.details.tables.length,initial.page.details.tables.length+1);
  assert.deepEqual(table.details.table.rows,data.rows);
  const stale=await call('call_operation',payload(initial.revision,'set_cell',{row:1,column:1,value:999}));
  assert.match(stale.error,/变化|重新读取/);
  await run('set_cell',{row:1,column:1,value:999},false);
  assert.deepEqual((await read()).page.details.table.rows,data.rows);
  await run('append_rows',{rows:[[5,15]]});
  const edited=await run('set_cell',{row:5,column:2,value:13});
  assert.deepEqual(edited.details.table.rows[4],[5,13]);
  const desc=await run('analyze',{method:'descriptive'});
  const report=frame.getByTestId('analysis-view');
  await report.filter({hasText:'Arm B'}).waitFor();
  const rows=await report.locator('tr:visible').filter({hasText:/Arm [AB]/}).allInnerTexts();
  for(const group of desc.details.result.groups){
    const row=rows.find(r=>r.includes(group.groupName));
    assert.ok(row,JSON.stringify(rows));
    assert.ok(row.includes(String(group.mean)),row);
  }
  assert.equal(desc.details.result.groups[0].mean,3);
  const welch=await run('analyze',{method:'welch_t',columns:[1,2],tail:'two_sided',alpha:0.01});
  assert.equal(welch.details.result.method,'welch_t');
  assert.equal(welch.details.result.alpha,0.01);
  assert.ok(welch.message.includes(String(welch.details.result.pValue)));
  const methodsText=await run('methods');
  assert.equal(methodsText.message,welch.details.methods);
  assert.match(methodsText.message,/Welch/);
  const chart=await run('create_plot',{title:'Study Δ',representation:'bar_points_sem',legend:true});
  assert.equal(chart.details.plot.errorBar,'sem');
  assert.equal(chart.details.plot.sourceId,table.details.table.id);
  assert.deepEqual(chart.details.plot.analysisIds,[welch.details.analysis.id]);
  const changed=await run('update_plot',{representation:'violin_points',palette:'viridis',title:'A and B'});
  assert.equal(changed.details.plot.id,chart.details.plot.id);
  assert.equal(changed.details.plot.palette,'viridis');
  await frame.locator('svg [data-role="violin"]').first().waitFor({state:'attached'});
  await frame.locator('svg text').filter({hasText:'A and B'}).first().waitFor();
  assert.deepEqual(fixture.requests,[]);
  assert.deepEqual(errors,[]);
  console.log('统计 MCP stdio 发现、审批与取消、旧状态拦截、录入、检验、Methods 和真实 SVG 图通过。');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
