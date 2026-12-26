// Local preview, real Chrome and two real upstream stdio servers. Model-free.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
const origin=fixture.origin;
let browser,client;
try{
  const post=(body,headers={origin,'x-bp-action':'page'})=>fetch(origin+'/__bp/mcp/native',{
    method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const discovery={op:'capabilities'};
  for(const headers of [{origin},{'x-bp-action':'page'},{origin:'http://localhost','x-bp-action':'page'}]){
    assert.equal((await post(discovery,headers)).status,403);
  }
  const capabilities=await (await post(discovery)).json();
  assert.equal(capabilities.operations?.length,5,JSON.stringify(capabilities));
  assert.ok(capabilities.operations.every(o=>o.readOnly));
  for(const body of [{op:'call',name:'export_file'},{op:'call',name:'image_native_sniff_format',args:{filePath:'/test'}}]){
    assert.equal((await post(body)).status,400);
  }
  const concurrent=await Promise.all(Array.from({length:4},()=>post({op:'call',name:'image_native_list_fixtures'})));
  assert.ok(concurrent.some(r=>r.status===429)&&concurrent.some(r=>r.ok));
  await Promise.all(concurrent.map(r=>r.json()));
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1440,height:860},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(25000);
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().endsWith('/__bp/mcp/native'))requests.push(req.postDataJSON());});
  const ask=page.locator('.ask:visible');
  const input=ask.locator('textarea');
  const chat=async(name,match,text=name+' {}')=>{
    const turns=ask.locator('.turn'), index=await turns.count();
    await input.fill(text);
    await input.press('Enter');
    const turn=turns.nth(index);
    await turn.locator('.chat-reply').waitFor();
    assert.match(await turn.locator('.chat-reply').innerText(),match);
    assert.match(await turn.locator('.chat-receipt summary').innerText(),new RegExp(name));
  };
  await page.goto(origin+'/?tool=sigcurve');
  await input.waitFor();
  assert.equal(requests.length,0,'MCP sharing is off by default');
  const open=async(tool,access)=>{
    await page.evaluate(options=>localStorage.setItem('bioplatform:agent',JSON.stringify(options)),{
      ...fixture.settings,mode:'commands',access,mcpAccess:access,mcp:true
    });
    await page.goto(origin+'/?tool='+tool);
    await page.locator('.bp-mcp-bar').filter({hasText:'已连接'}).waitFor();
    client??=await connectMcp(origin);
    const {pages}=await client.call('list_pages');
    const shared=pages.find(item=>item.tool===tool);
    assert.equal(shared?.access,access);
    return shared.id;
  };
  const tab=await open('sigcurve','direct');
  const call=async(name,args)=>{
    const data=await client.call(name,args);
    assert.ok(!data.error,name+': '+data.error);
    return data;
  };
  const invoke=async(tab,name,args={},reject)=>{
    const {revision}=await call('list_operations',{tab});
    const data=await client.call('call_operation',{tab,revision,name,args,picture:false});
    if(reject)assert.match(data.error,reject);
    else assert.ok(!data.error,name+': '+data.error);
    return data;
  };
  const ops=async tab=>(await call('list_operations',{tab})).operations.filter(o=>o.name.includes('_native_'));
  const stats=await ops(tab);
  assert.deepEqual(stats.map(o=>o.inputSchema.required),[[],[],['method']]);
  assert.ok(stats.every(o=>o.name.startsWith('stats_native_')&&o.readOnly));
  const table={name:'Whole grid',columns:['Alpha','Beta'],rows:[[1,4],[2,5],[3,6],[4,7],[5,8],[9,12]]};
  await invoke(tab,'stats_create_table',table);
  const before=await call('read_data',{tab});
  assert.deepEqual(before.table.rows,table.rows);
  const snapshot=await call('read_page',{tab});
  assert.equal(snapshot.page.details.table.truncated,true,'preview must not be used as the full table');
  const desc=await invoke(tab,'stats_native_run_descriptive');
  assert.equal(desc.server,'sigcurve');
  assert.equal(desc.scope,'isolated');
  assert.equal(desc.source.kind,'current');
  assert.equal(desc.source.id,before.table.id);
  assert.deepEqual(desc.steps,['create_table','run_descriptive']);
  assert.deepEqual(desc.result.groups.map(g=>[g.groupName,g.n,g.mean]),[['Alpha',6,4],['Beta',6,7]]);
  await chat('stats_native_run_descriptive',/独立复核.*Whole grid.*未改动当前项目[\s\S]*Alpha.*均值 4/,'用原生 MCP 复核当前表的描述统计');
  await chat('stats_native_run_hypothesis_test',/独立复核.*Whole grid[\s\S]*welch_t[\s\S]*P = 0\./,'复核 Welch t 检验');
  const assumptions=await invoke(tab,'stats_native_check_assumptions');
  assert.equal(assumptions.result.perGroup[0].n,6);
  const independent=await invoke(tab,'stats_native_run_hypothesis_test',{
    columns:['A','B'],rows:[[1,4],[2,5],[3,6]],method:'welch_t'
  });
  assert.equal(independent.source.kind,'provided');
  assert.ok(Math.abs(independent.result.pValue-0.0213116411287567)<1e-12);
  assert.deepEqual(await call('read_data',{tab}),before);
  await invoke(tab,'stats_native_run_descriptive',{columns:table.columns},/同时/);
  const frame=page.frameLocator('iframe:not([inert])');
  await frame.locator('[data-cell="0:0"]').click();
  await page.keyboard.press('Control+e');
  await frame.locator('[data-cell="0:0"].excluded').waitFor();
  await call('wait_for_page',{tab,noDialog:true});
  await invoke(tab,'stats_native_run_descriptive',{},/排除项/);
  await invoke(tab,'stats_create_table',{...table,kind:'xy',name:'XY'});
  await invoke(tab,'stats_native_run_descriptive',{},/column/);
  const wide=Array.from({length:65},(_,i)=>'G'+i).join(',')+'\n'+[1,2,3].map(v=>Array(65).fill(v).join(',')).join('\n');
  await call('plot_table',{tab,table:wide,chart:'bar',name:'Too wide'});
  assert.equal((await call('read_data',{tab})).table.truncated,true);
  await invoke(tab,'stats_native_run_descriptive',{},/完整数据表/);
  const imageTab=await open('pixelogy','read');
  assert.deepEqual((await ops(imageTab)).map(o=>o.name),['image_native_list_fixtures','image_native_sniff_format']);
  const fixtures=await invoke(imageTab,'image_native_list_fixtures');
  assert.equal(fixtures.server,'pixelogy');
  assert.equal(fixtures.fixtures.length,fixtures.count);
  const png=await invoke(imageTab,'image_native_sniff_format',{headerBase64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'});
  assert.equal(png.format,'png');
  assert.equal(png.recognized,true);
  await chat('image_native_list_fixtures',/Pixelogy 原生 MCP 示例目录[\s\S]*confocal_4ch_3d_v1/,'列出原生 MCP 示例');
  assert.equal(fixture.requests.length,0);
  assert.deepEqual(errors,[]);
  console.log('Native MCP passed: SigCurve '+desc.version+', Pixelogy '+png.version+', stdio and chat, read-only unchanged workspace');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
