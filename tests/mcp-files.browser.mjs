// The client names paths. Only the bridge can read them or create the exported
// files. All input, output and symlink targets are private to this test run.
import assert from 'node:assert/strict';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
let browser,client,root;
try {
  root=await mkdtemp(join(tmpdir(),'bp-mcp-files-'));
  const hidden=join(root,'.private'),alias=join(root,'linked-folder'),linked=join(root,'linked.csv');
  const csv=join(root,'Plate Δ.csv'),secret=join(root,'.hidden.csv'),inner=join(hidden,'inner.csv');
  const text='Arm A,Arm B\n2,9\n3,12\n4,14\n';
  await mkdir(hidden);
  await writeFile(csv,text);
  await writeFile(secret,'Red,Blue\n1,2\n');
  await writeFile(inner,'Keep,Unchanged\n9,8\n');
  await symlink(secret,linked,'file');
  await symlink(hidden,alias,'dir');

  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1512,height:950},locale:'zh-CN',serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('download',()=>errors.push('页面绕过 MCP 触发了浏览器下载。'));
  page.setDefaultTimeout(15000);
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({...settings,mcp:true,access:'direct',mcpAccess:'direct'}));
  },fixture.settings);
  await page.goto(fixture.origin+'/?tool=sigcurve');
  await page.locator('.ask .bp-mcp-bar').filter({hasText:'直接操作'}).waitFor();
  const frame=page.frameLocator('iframe:not([inert])');
  client=await connectMcp(fixture.origin);
  const shared=(await client.call('list_pages')).pages.find(p=>p.tool==='sigcurve');
  assert.equal(shared?.access,'direct');
  const tab=shared.id;
  const send=(name,args={})=>client.call(name,{tab,...args});
  async function ask(name,args){
    const reply=await send(name,args);
    assert.ok(!reply.error,name+' '+reply.error);
    return reply;
  }
  const before=await ask('read_page');
  for(const path of [secret,inner,linked,join(alias,'inner.csv')]){
    const blocked=await send('give_files',{files:[{path}],picture:false});
    assert.match(blocked.error,/隐藏/);
  }
  // Do not pass even a valid file to the page if another in the batch is hidden.
  assert.match((await send('give_files',{files:[{path:csv},{path:linked}],picture:false})).error,/隐藏/);
  assert.match((await send('give_files',{files:[{path:root}],picture:false})).error,/不是文件/);
  assert.deepEqual((await ask('read_page')).page.details,before.page.details);

  const opened=await ask('give_files',{files:[{path:csv}],picture:false});
  assert.equal(opened.page.subject,basename(csv));
  assert.equal(opened.page.details.modal,'import-wizard');
  assert.ok(!JSON.stringify(opened).includes(root),'本机完整路径不应传给页面');
  await frame.getByTestId('import-dry-run-preview').filter({hasText:basename(csv)}).waitFor();
  const {text:controls}=await ask('read_content',{search:'追加数据表'});
  const ref=controls.match(/\[(e\d+)\] 按钮 “追加数据表”/)?.[1];
  assert.ok(ref,controls);
  await ask('operate',{steps:[{do:'click',ref}],picture:false});
  const data=await ask('read_data',{table:'Plate Δ'});
  assert.deepEqual(data.table.columns,['Arm A','Arm B']);
  assert.deepEqual(data.table.rows,[[2,9],[3,12],[4,14]]);
  assert.equal((await ask('read_page')).page.details.tableCount,before.page.details.tableCount+1);

  // run_action takes both parameterized methods and ordinary palette commands.
  const catalogue=await ask('list_operations');
  assert.ok(catalogue.operations.some(op=>op.name==='stats_select_table'));
  const select={action:'stats_select_table',args:{table:data.table.id},revision:catalogue.revision,picture:false};
  const selected=await ask('run_action',select);
  assert.equal(selected.page.details.activeId,data.table.id);
  const chart=await ask('run_action',{action:'stats_create_plot',args:{name:'File chart',title:'Local CSV Plot',representation:'bar_only'},
    revision:selected.revision,picture:false});
  assert.equal(chart.page.details.plot.sourceId,data.table.id);
  assert.equal(chart.page.details.plot.title,'Local CSV Plot');
  assert.match((await send('run_action',select)).error,/变化|重新读取/);
  await frame.locator('svg text').filter({hasText:'Local CSV Plot'}).first().waitFor();
  const action='tool:plot-svg';
  assert.ok((await ask('list_actions',{query:action})).actions.some(item=>item.id===action));
  const save=folder=>send('run_action',{action,folder,picture:false});
  for(const folder of [hidden,join(root,'.new'),alias,join(alias,'must-not-exist')]){
    const blocked=await save(folder);
    assert.match(blocked.error,/隐藏/);
    assert.ok(!blocked.saved);
  }
  assert.deepEqual(await readdir(hidden),['inner.csv']);
  await assert.rejects(lstat(join(root,'.new')),{code:'ENOENT'});

  const folder=join(root,'Exports','Results');
  async function exportSvg(){
    const result=await save(folder);
    assert.ok(!result.error,result.error);
    assert.equal(result.saved?.length,1,JSON.stringify(result.notes));
    const [path]=result.saved;
    assert.equal(dirname(path),folder);
    assert.match(path,/\.svg$/);
    const content=await readFile(path,'utf8');
    assert.match(content,/<svg\b/);
    assert.match(content,/Local CSV Plot/);
    return {path,content};
  }
  const first=await exportSvg();
  const next=n=>first.path.replace(/\.svg$/,' ('+n+').svg');
  const second=await exportSvg();
  assert.equal(second.path,next(2));
  // An occupied candidate can itself be a link. Never write through it.
  await symlink(inner,next(3),'file');
  assert.equal((await exportSvg()).path,next(4));
  assert.ok((await lstat(next(3))).isSymbolicLink());
  assert.equal(await readFile(first.path,'utf8'),first.content);
  assert.equal(await readFile(second.path,'utf8'),second.content);
  assert.equal(await readFile(inner,'utf8'),'Keep,Unchanged\n9,8\n');
  assert.equal(await readFile(csv,'utf8'),text);
  assert.deepEqual(errors,[]);
  assert.deepEqual(fixture.requests,[]);
  console.log('MCP 文件测试通过。已拒绝隐藏路径和指向隐藏位置的链接，读取本地 CSV，带参数执行 run_action，同名导出保留已有文件和链接。');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
  if(root)await rm(root,{recursive:true,force:true});
}
