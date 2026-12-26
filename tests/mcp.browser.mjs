import {resources,executable} from './desktop-client.mjs';
// Actual MCP stdio client -> local preview -> active Chrome tab. No external API.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {connectMcp} from './mcp-client.mjs';
import installed from '../app/shared/installed.json' with {type:'json'};
import {execFileSync} from 'node:child_process';
const fixture=process.env.BP_BASE?{origin:process.env.BP_BASE,async close(){}}:await startPiFixture();
assert.match(fixture.origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const browser=await chromium.launch({channel:'chrome'});
const client=await connectMcp(fixture.origin);
const call=client.call;
try {
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1490,height:980}});
  page.setDefaultTimeout(9000);
  await page.goto(fixture.origin+'/?tool=cytocount');
  const ask=page.locator('.ask');
  const f=page.frameLocator('iframe:not([inert])');
  const bar=ask.locator('.bp-mcp-bar');
  const button=name=>bar.getByRole('button',{name});
  await ask.locator('form textarea').waitFor();
  assert.equal(await bar.count(),0);
  const unauth=await fetch(fixture.origin+'/__bp/mcp/call',{method:'POST',headers:{'content-type':'application/json'},body:'{"op":"pages"}'});
  assert.equal(unauth.status,403);
  async function share(access){
    await ask.locator('.mode button[title=助手设置]').click();
    await page.getByLabel('操作权限').selectOption(access);
    await page.getByLabel(/允许本机 MCP/).check();
    // Do not modify the system clipboard in tests.
    await page.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{window.mcpConfig=JSON.parse(text);}}));
    await page.getByRole('button',{name:'复制 MCP 配置'}).click();
    await page.getByText('已复制，可粘贴到 MCP 客户端。').waitFor();
    const config=await page.evaluate(()=>window.mcpConfig.mcpServers.bioplatform);
    assert.equal(config.env.BP_PORT,new URL(fixture.origin).port);
    assert.ok(config.args[0].endsWith('/app/mcp/server.mjs'));
    assert.equal(config.command,executable);
    const printed=execFileSync(executable,[(resources?resources+'/':'')+'app/mcp/config.mjs'],{env:{...process.env,BP_PORT:config.env.BP_PORT}});
    assert.deepEqual(config,JSON.parse(printed).mcpServers.bioplatform);
    await page.getByRole('button',{name:'保存设置'}).click();
    await bar.filter({hasText:access==='read'?'只读':'逐次确认'}).waitFor();
    let tabs;
    for(let i=0;i<40;i++){
      tabs=(await call('list_pages')).pages;
      if(tabs?.length===1&&tabs[0].access===access)break;
      await page.waitForTimeout(50);
    }
    assert.equal(tabs.length,1);
    assert.equal(tabs[0].tool,'cytocount');
    return tabs[0].id;
  }
  const readonly=await share('read');
  const read=await call('read_page',{tab:readonly});
  assert.equal(read.tool,'cytocount');
  assert.ok(read.page.view.headings);
  const command={revision:read.revision,action:'tool:#loadDefaultDemoBtn'};
  assert.match((await call('run_action',{tab:readonly,...command})).error,/仅允许读取/);
  // Reject before action lookup, file access or argument-dependent dispatch.
  for(const [name,args] of Object.entries({
    open_tool:{tool:'sigcurve'},operate:{steps:[{do:'press',key:'Escape'}]},
    give_files:{files:[{path:'/example.csv'}]},draw_figure:{new:{width:90}},
    plot_table:{table:'X,Y\n1,2'},export_figure:{format:'svg'},
    call_operation:{revision:read.revision,name:'stats_analyze',args:{method:'welch_t'}}
  })){
    assert.match((await call(name,{...args,tab:readonly})).error,/仅允许读取/,name);
  }
  assert.equal((await call('read_page',{tab:readonly})).revision,read.revision);
  assert.equal(await button('确认执行').count(),0);
  const tab=await share('confirm');
  assert.notEqual(tab,readonly);
  assert.ok((await call('read_page',{tab:readonly})).error);
  const links=await call('list_actions',{tab,query:'open:'});
  assert.deepEqual(links.actions.map(t=>t.id).filter(id=>id.startsWith('open:')).sort(),
    Object.keys(installed).filter(id=>id!=='cytocount').map(id=>'open:'+id).sort());
  assert.ok((await call('run_action',{tab,revision:links.revision,action:'open:asreview'})).error);
  const list=await call('list_actions',{tab,query:'明场'});
  assert.ok(list.actions.some(t=>t.id===command.action));
  assert.ok((await call('run_action',{tab,revision:list.revision,action:'tool:nonexistent'})).error);
  const act=()=>call('run_action',{tab,revision:list.revision,action:command.action});
  let pending=act();
  await button('取消').click();
  assert.match((await pending).error,/取消/);
  assert.ok(await f.locator('#exportMenuBtn').isDisabled());
  pending=act();
  await button('确认执行').waitFor();
  await f.locator('#loadDefaultDemoBtn').click();
  await ask.locator('.facts').filter({hasText:'活细胞'}).waitFor();
  await button('确认执行').click();
  assert.match((await pending).error,/变化/);
  assert.match((await act()).error,/变化/);
  const after=await call('wait_for_page',{tab,contains:'活细胞',after:list.revision,noDialog:true});
  assert.ok(after.ready);
  assert.ok(after.guide.includes('计数'));
  assert.equal(after.page.facts[0].note,await f.locator('#liveCount').innerText());
  assert.ok(after.page.view.fields.length || after.page.view.selected.length);
  // An edit can still be pending in the input before the tool publishes a store update.
  const dilution=f.locator('#dilutionInput'), original=await dilution.inputValue();
  const edited=call('run_action',{tab,revision:after.revision,action:'tool:send-summary'});
  await button('确认执行').waitFor();
  await dilution.evaluate(el=>{el.value='3.5';});
  await button('确认执行').click();
  assert.match((await edited).error,/变化/);
  await dilution.evaluate((el,value)=>{el.value=value;},original);
  const revision=(await call('list_actions',{tab})).revision;
  const transfer=call('run_action',{tab,revision,action:'tool:send-summary'});
  await button('确认执行').waitFor();
  page.once('dialog',d=>d.type()==='confirm'&&/汇总 CSV.*统计/.test(d.message())?d.accept():d.dismiss());
  await button('确认执行').click();
  const receipt=await transfer;
  assert.equal(receipt.changedPage,true,JSON.stringify(receipt));
  assert.match(receipt.message,/_summary\.csv/);
  await ask.locator('.subject').filter({hasText:/_summary\.csv/}).waitFor();
  await bar.filter({hasText:'已连接'}).waitFor();
  const dest=(await call('list_pages')).pages.find(t=>t.tool==='sigcurve');
  const preview=await call('read_page',{tab:dest.id});
  assert.match(preview.page.summary.join(' '),/尚未应用/);
  assert.ok(preview.page.view.dialogs.length);
  const waiting=await call('wait_for_page',{tab:dest.id,noDialog:true,timeoutSeconds:1});
  assert.equal(waiting.ready,false);
  assert.ok(waiting.page.view.dialogs.length);
  assert.notEqual(dest.id,tab);
  await page.getByRole('button',{name:'返回首页'}).click();
  await bar.waitFor({state:'detached'});
  await page.waitForTimeout(200);
  const homePages=(await call('list_pages')).pages;
  assert.equal(homePages.length,1);
  assert.equal(homePages[0].tool,'home');
  assert.notEqual(homePages[0].id,dest.id);
  const opening=call('open_tool',{tab:homePages[0].id,tool:'sigcurve'});
  await page.locator('.bp-home-confirm').getByRole('button',{name:'取消'}).click();
  assert.match((await opening).error,/取消/);
  assert.deepEqual((await call('list_pages')).pages,homePages);
  console.log('MCP stdio 读写、撤回、拒绝旧状态、只读、取消及关闭共享通过。');
}finally{
  await client.close();
  await browser.close();
  await fixture.close();
}
