// Exercise the shared assistant in a clean browser profile. All mutations use
// the visible UI. Inspect storage only to verify persistence and erasure.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const fixture=await startPiFixture();
let browser;
try {
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:1370,height:820},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const assistant=page.locator('.ask:visible');
  const input=assistant.locator('textarea');
  const list=assistant.getByRole('region',{name:'对话列表'});
  const search=list.getByRole('searchbox',{name:'搜索对话'});
  const titles=list.locator('.chat-title');
  const turns=assistant.locator('.turn');
  const button=(name,root=assistant)=>root.getByRole('button',{name,exact:true});
  const row=title=>list.locator('.chat-row').filter({has:page.getByRole('button',{name:title,exact:true})});
  const dialog=assistant.getByRole('alertdialog');
  const storage=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('bioplatform:conversation:v1:'))
    .map(k=>JSON.parse(localStorage.getItem(k))));
  const open=async()=>{
    await button('对话列表').click();
    await search.waitFor();
  };
  const reload=async()=>{
    await page.reload();
    await input.waitFor();
  };
  const send=async text=>{
    const index=await turns.count();
    await input.fill(text);
    await input.press('Enter');
    const turn=turns.nth(index);
    await turn.locator('.chat-reply').waitFor();
    await assistant.locator('.chat-stop').waitFor({state:'detached'});
    assert.equal(await turn.locator('.mine').textContent(),text);
    assert.equal(await input.inputValue(),'');
  };
  const inspect=async(name,questions,draft='')=>{
    await input.waitFor();
    assert.equal(await assistant.locator('.chat-name').textContent(),name);
    assert.deepEqual(await turns.locator('.mine').allTextContents(),questions);
    assert.equal(await input.inputValue(),draft);
  };
  const manage=async(title,action)=>{
    await button('对话操作',row(title)).click();
    await button(action,row(title)).click();
  };
  const menu=async action=>{
    await button('更多').click();
    await assistant.getByRole('menuitem',{name:action,exact:true}).click();
    await dialog.waitFor();
  };

  await page.goto(fixture.origin+'/?tool=cytocount');
  await input.waitFor();
  await open();
  await list.getByText('还没有对话').waitFor();
  await button('新建对话',list).click();
  const first='当前状态',second='先别执行 Sample-Q7',draft='保留这段未发送的草稿',title='计数记录 A',fork='分支 · '+title;
  await send(first);
  await send(second);
  await input.fill(draft);
  await reload();
  await inspect(first,[first,second],draft);
  await open();
  assert.deepEqual(await titles.allTextContents(),[first]);
  await manage(first,'重命名');
  const rename=list.getByLabel('对话标题');
  await rename.fill('  ');
  assert.equal(await button('保存',list).isDisabled(),true);
  await rename.fill('  '+title+'  ');
  await rename.press('Enter');
  await manage(title,'置顶');
  await button('新建对话',list).click();
  const note='未发送的另一个问题';
  await input.fill(note);
  await reload();
  await inspect(note,[],note);
  await open();
  assert.deepEqual(await titles.allTextContents(),[title,note]);
  await button('对话操作',row(title)).click();
  await button('取消置顶',row(title)).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await row(title).getByRole('group').count(),0);
  await search.fill('找不到的词');
  await list.getByText('没有匹配的对话').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(),'');
  for (const term of ['计数记录','sample-q7','没有执行操作','read_page',draft]) {
    await search.fill(term);
    assert.deepEqual(await titles.allTextContents(),[title],term);
  }
  await search.press('Enter');
  await inspect(title,[first,second],draft);
  await open();
  await manage(title,'归档');
  assert.deepEqual(await titles.allTextContents(),[note]);
  await button('返回对话',list).click();
  await inspect('新对话',[]);
  await reload();
  await open();
  await button('已归档',list).click();
  assert.deepEqual(await titles.allTextContents(),[title]);
  await manage(title,'恢复');
  await button('最近对话',list).click();
  await button(title,list).click();
  await inspect(title,[first,second],draft);

  await button('从这里新建分支',turns.first()).click();
  await inspect(fork,[first]);
  await send('先别执行分支问题');
  await button('删除这一轮',turns.first()).click();
  await button('取消',dialog).click();
  assert.equal(await turns.count(),2);
  await button('删除这一轮',turns.first()).click();
  await button('确认删除',dialog).click();
  await reload();
  await inspect(fork,['先别执行分支问题']);
  await input.fill('这条草稿要一起清空');
  await menu('清空对话');
  await button('确认删除',dialog).click();
  await reload();
  await inspect(fork,[]);
  await menu('删除对话');
  await button('确认删除',dialog).click();
  await inspect('新对话',[]);
  await open();
  assert.deepEqual(await titles.allTextContents(),[title,note]);
  await manage(note,'删除');
  await button('取消',row(note)).click();
  assert.equal(await row(note).count(),1);
  await manage(note,'删除');
  await button('确认删除',row(note)).click();
  assert.deepEqual(await titles.allTextContents(),[title]);
  await button(title,list).click();
  await inspect(title,[first,second],draft);
  const saved=await storage();
  assert.equal(saved.length,1);
  assert.equal(saved[0].pinned,true);
  assert.equal(saved[0].archived,false);
  assert.deepEqual(saved[0].messages.map(m=>m.ask),[first,second]);
  await open();
  await manage(title,'删除');
  await button('确认删除',row(title)).click();
  await reload();
  await inspect('新对话',[]);
  await open();
  await list.getByText('还没有对话').waitFor();
  assert.deepEqual(await storage(),[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(fixture.requests,[]);
  console.log('Chrome 对话列表通过。草稿、标题、置顶、搜索、归档恢复、分支、删除、清空、取消和刷新均已验证。');
}finally{
  await browser?.close();
  await fixture.close();
}
