// Only the stdio client drives SigCurve. Chrome is queried independently to
// compare the actual SVG and native analysis table before and after a tab switch.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {openWorkspace} from './background.mjs';

const fixture=await startPiFixture();
let browser,client;
try {
  browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:[
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
  ]});
  const cdp=await browser.newBrowserCDPSession();
  const inspect=await openWorkspace(cdp,fixture.origin+'/?tool=sigcurve',{...fixture.settings,mcp:true,access:'direct',mcpAccess:'direct'});
  client=await connectMcp(fixture.origin);
  const call=async(name,args)=>{
    const result=await client.call(name,args);
    assert.ok(!result.error,name+' '+result.error);
    return result;
  };
  let shared;
  for(let i=0;i<160&&!shared;i++){
    await pause(100);
    shared=(await client.call('list_pages')).pages?.find(p=>p.tool==='sigcurve');
  }
  assert.equal(shared?.access,'direct',await inspect(()=>document.body.innerText.slice(0,250)));
  const tab=shared.id;
  const operations=(await call('list_operations',{tab})).operations;
  assert.ok(operations.some(o=>o.name==='stats_plot_table'&&!o.readOnly));
  assert.ok(operations.some(o=>o.name==='stats_read_data'&&o.readOnly));
  const table='Arm A,Arm B\n1,5\n2,7\n3,8\n4,12\n5,13';
  const rows=[[1,5],[2,7],[3,8],[4,12],[5,13]];
  async function run(name,hidden) {
    assert.equal(await inspect(()=>document.hidden),hidden);
    const chart=await call('plot_table',{tab,table,name});
    assert.equal(chart.table.name,name);
    assert.deepEqual(chart.table.rows,rows);
    assert.equal(chart.plot.sourceId,chart.table.id);
    assert.equal(chart.page.details.activeId,chart.plot.id);
    const figure=await inspect(()=>{
      const doc=document.querySelector('iframe:not([inert])').contentDocument;
      return {hidden:doc.hidden,labels:[...doc.querySelectorAll('svg text')].map(t=>t.textContent),
        points:doc.querySelectorAll('svg [data-role="data-point"]').length};
    });
    assert.equal(figure.hidden,hidden);
    assert.ok(figure.labels.includes(name),JSON.stringify(figure));
    assert.equal(figure.points,10);
    const analyze=async method=>{
      const {revision}=await call('read_page',{tab});
      return call('call_operation',{tab,revision,name:'stats_analyze',args:{method},picture:false});
    };
    const desc=await analyze('descriptive');
    const readReport=()=>inspect(()=>{
      const doc=document.querySelector('iframe:not([inert])').contentDocument;
      return [...doc.querySelectorAll('[data-testid="analysis-view"] tr')].map(tr=>[...tr.cells].map(c=>c.textContent));
    });
    const report=await readReport();
    const welch=await analyze('welch_t');
    const comparison=await readReport();
    const data=await call('read_data',{tab});
    assert.equal(data.table.name,name);
    assert.deepEqual(data.table.rows,rows);
    assert.equal(data.plots[0].id,chart.plot.id);
    assert.equal(data.analyses.length,2);
    const [summary,test]=data.analyses;
    assert.deepEqual(summary.result,desc.page.details.result);
    assert.deepEqual(test.result,welch.page.details.result);
    assert.equal(test.result.method,'welch_t');
    assert.ok(test.result.pValue>=0.0001&&test.result.pValue<1);
    // SigCurve's fmtP displays three significant digits for this range.
    const estimate=comparison.find(row=>row[0]==='Arm A');
    assert.equal(estimate?.at(-1),test.result.pValue.toPrecision(3),JSON.stringify(comparison));
    assert.equal(Number(estimate[2]),test.result.estimateA);
    assert.equal(Number(estimate[1]),test.result.nA);
    assert.ok(welch.message.includes(String(test.result.pValue)));
    assert.equal(test.methods,welch.page.details.methods);
    assert.match(test.methods,/Welch/);
    for(const g of summary.result.groups){
      const row=report.find(r=>r.includes(g.groupName));
      assert.ok(row,JSON.stringify(report));
      assert.ok(row.some(v=>Number(v)===g.mean),JSON.stringify(row));
    }
    assert.deepEqual(summary.result.groups.map(g=>g.mean),[3,9]);
    assert.deepEqual(await inspect(()=>[document.hidden,window.approvals]),[hidden,0]);
    return {rows:data.table.rows,results:data.analyses.map(a=>a.result)};
  }
  const foreground=await run('Foreground Δ',false);
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  await cdp.send('Target.activateTarget',{targetId});
  const background=await run('Background Δ',true);
  assert.deepEqual(background,foreground);
  assert.deepEqual((await call('read_data',{tab,table:'Foreground Δ'})).table.rows,rows);
  assert.equal((await call('read_data',{tab})).table.name,'Background Δ');
  assert.deepEqual(fixture.requests,[]);
  console.log('统计页真实 Chrome 前台和后台均通过 stdio 直接导入 CSV、作图、描述统计、Welch 检验和回读。页面数字一致，全程未确认、未调用模型。');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
