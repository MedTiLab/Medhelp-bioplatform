// node tests/pi-pages.browser.mjs [pixelogy ...]
// Real Chrome, Pi and page commands with a scripted local model by default.
// BP_PI_LIVE=1 explicitly opts into the configured local model using the fixed synthetic prompts
// below. BP_PI_READ=1 also sends a separate status prompt in that mode.
// Each tool gets a fresh browser profile.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {SHOWN} from '../app/shared/tools.ts';
import {startPiFixture} from './pi-fixture.mjs';

const live=process.env.BP_PI_LIVE==='1';
// [prompt, expected Pi action id, visible change inside the real tool]
const prompts={
  pixelogy:['帮我打开一个示例看看','option:sample','canvas.sensor'],
  flowcyto:['我想看看快速指南和快捷键','tool:操作|快速指南和快捷键','[role=dialog][aria-label="快速指南和常用流程"]'],
  cytocount:['帮我试用一下明场的例子','tool:#loadDefaultDemoBtn','#exportMenuBtn:enabled'],
  scidigitizer:['试一下自带的示例图','tool:workbench-demo','main.app-shell:not([hidden])'],
  pstash:['帮我调出命令面板','tool:commands','[aria-label="Command Palette"],[aria-label="命令面板"]'],
  bondsmith:['打开命令面板','tool:ui.command_palette','.palette-dialog .palette-input'],
  molstar:['打开本地文件','tool:open','text=选择文件…'],
  cytoscape:['帮我打开数据菜单','tool:toolbar-data-menu-menu-button','text=从 NDEx 打开网络…'],
  sigcurve:['我想导入数据','tool:tool-import','[role=dialog][aria-labelledby^="import-wiz"]'],
  figsmith:['请新建一张组图','tool:new-plate','[data-testid=stage]'],
  biosketcher:['看一下图标的署名','tool:5','[data-tab=credits].active'],
  gelfigure:['请打开示例','tool:btnDemo','#preview svg'],
  blotfigure:['打开使用说明','tool:btnHelp','#helpDlg']
};
// The tool may update its DOM a frame before publishing the new status.
const expectedAfter={
  pixelogy:'蛋白凝胶梯度稀释（NIH）',cytocount:'活细胞',scidigitizer:'fig1.png',
  figsmith:'已选 0 个对象',biosketcher:'署名',gelfigure:'demo_gel.tif',
  sigcurve:'导入数据'
};

const water = [
  'HEADER    SYNTHETIC WATER',
  'HETATM    1  O   HOH A   1      10.000  10.000  10.000  1.00 20.00           O',
  'HETATM    2  H1  HOH A   1      10.960  10.000  10.000  1.00 20.00           H',
  'HETATM    3  H2  HOH A   1       9.760  10.930  10.000  1.00 20.00           H',
  'CONECT    1    2    3','END','',
].join('\n');

// Each action must change the actual tool, independently of the assistant's message.
const cases = {
  async pixelogy({run,read}){
    await run('Real sample|蛋白凝胶梯度稀释（NIH）','canvas.sensor');
    await read('蛋白凝胶梯度稀释（NIH）','276 × 467');
    await run('R|矩形','canvas.sensor.Rectangle');
  },
  async flowcyto({run,read}){
    await read('Healthy Donor 1','个事件');
    await run('操作|隐藏侧栏','.railToggle[aria-expanded=false]');
    await run('操作|快速指南和快捷键','[role=dialog][aria-label="快速指南和常用流程"]');
  },
  async cytocount({f,run,read}){
    await run('#loadDefaultDemoBtn','#exportMenuBtn:enabled');
    const liveCount=await f.locator('#liveCount').innerText(), deadCount=await f.locator('#deadCount').innerText();
    const state=await read('活细胞','死细胞');
    assert.deepEqual(state.facts.slice(0,2).map(item=>item.note),[liveCount,deadCount]);
    await run('[data-tab=params]','#tab-params.active');
  },
  async scidigitizer({run,read}){
    await run('workbench-demo','main.app-shell:not([hidden])');
    await read('fig1.png','数据点');
    await run('select-plot','#mode-hint:has-text("从一个角拖到对角")');
  },
  async pstash({f,run,read}){
    await read('pET28a-eGFP','已打开的标签');
    const commands=f.locator('[aria-label="Command Palette"],[aria-label="命令面板"]').first();
    await run('commands',commands);
    await commands.press('Escape');
    await commands.waitFor({state:'hidden'});
    await run('settings',f.getByRole('dialog').filter({hasText:/Workbench Settings|工作台设置/}));
  },
  async bondsmith({run,read}){
    await read('C9H8O4','精确质量');
    await run('mode.spectra','.mode-tab.is-active:nth-child(2)');
    await read('多重峰','归属关联');
    await run('ui.command_palette','.palette-dialog .palette-input');
  },
  async molstar({page,f,run,read}){
    const file={name:'Pi-test-water.pdb',mimeType:'chemical/x-pdb',buffer:Buffer.from(water)};
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),run('open',f.getByText('选择文件…',{exact:true}))]);
    await chooser.setFiles(file);
    await f.getByText(file.name,{exact:true}).first().waitFor();
    await f.getByText('应用',{exact:true}).last().click();
    await page.locator('.ask .facts').getByText('3',{exact:true}).waitFor();
    const state=await read('已载入结构','结构元素');
    assert.deepEqual(state.facts.map(item=>item.note),['1','3']);
    // Zoom out using the actual canvas. The initial distance can change while
    // representations are built, so check that reset brings the view back in.
    const frame=page.frames().find(frame=>frame.url().includes('/molstar/'));
    await f.locator('.msp-viewport canvas').first().hover();
    const z=()=>window.bpViewer.plugin.canvas3d.camera.getSnapshot().position[2];
    await frame.waitForFunction(()=>window.bpViewer.plugin.canvas3d.camera.getSnapshot().target[2]>9);
    for(let i=0;i<4;i++){
      const before=await frame.evaluate(z);
      await page.mouse.wheel(0,90);
      await frame.waitForFunction(value=>window.bpViewer.plugin.canvas3d.camera.getSnapshot().position[2]>value+0.1,before);
    }
    const zoomed=await frame.evaluate(z);
    await run('reset',null);
    await frame.waitForFunction(value=>window.bpViewer.plugin.canvas3d.camera.getSnapshot().position[2]<value-1,zoomed);
  },
  async cytoscape({f,run,read}){
    const upload=f.getByTestId('file-upload-dropzone');
    await run('open',upload);
    await upload.locator('input[type=file]').setInputFiles({
      name:'links.sif',mimeType:'text/plain',buffer:Buffer.from('Alpha edge Bravo\nBravo edge Charlie\n')
    });
    const state=await read('links.sif','节点','边');
    assert.deepEqual(state.facts.map(item=>item.note),['3','2']);
    await run('image',f.getByText('透明背景',{exact:true}).first());
  },
  async sigcurve({f,run,read}){
    await read('Kinase Inhibitor IC50 Dose-Response','已收敛');
    const wizard=f.locator('[role=dialog][aria-labelledby^="import-wiz"]');
    await run('tool-import',wizard);
    await read('导入数据');
    await wizard.getByRole('button',{name:'关闭窗口'}).click();
    await read('Kinase Inhibitor IC50 Dose-Response');
    await run('tool-help-guide','[data-testid=help-tab-data]');
  },
  async figsmith({f,run,read,submit}){
    await run('new-plate','[data-testid=stage]');
    await read('已选 0 个对象','投稿检查');
    await run('add-rect','[data-testid=stroke-dash-solid]');
    await read('已选 1 个对象','投稿检查');
    assert.deepEqual(await f.locator('body').evaluate(()=>Object.values(window.__figsmith.doc().nodes).map(n=>n.type)),['shape']);
    // Selection names are now visible. Switch targets and back so even with
    // an identical final snapshot the previous proposal must remain stale.
    await run('add-rect',null);
    const body=f.locator('body');
    assert.equal(await body.evaluate(()=>Object.keys(window.__figsmith.doc().nodes).length),2);
    const prior=await read('已选 1 个对象','投稿检查','2 个对象，Main');
    const grid=await body.evaluate(()=>window.__figsmith.studio.get().showGrid);
    const {current}=await submit('执行 '+(grid?'hide-grid':'show-grid'));
    const confirm=current.getByRole('button',{name:'确认执行'});
    await confirm.waitFor();
    await body.evaluate(async()=>{
      const {studio,doc}=window.__figsmith;
      const initial=studio.get().selection;
      const next=Object.keys(doc().nodes).find(key=>!initial.includes(key));
      studio.set({selection:[next]});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      studio.set({selection:initial});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await confirm.click();
    await current.getByText(/已经变化/).waitFor();
    assert.equal(await body.evaluate(()=>window.__figsmith.studio.get().showGrid),grid);
    assert.deepEqual((await read('已选 1 个对象')).facts,prior.facts);
  },
  async biosketcher({page,f,run,read}){
    const name='Pi Sample 007 · 实验 A';
    await f.locator('#docTitle').fill(name);
    await f.locator('#docTitle').press('Tab');
    await read(name);
    await run('5','[data-tab=credits].active');
    await page.locator('.ask .facts').getByText('署名',{exact:true}).waitFor();
    assert.equal((await read('署名')).facts.find(fact=>fact.text==='当前面板').note,'署名');
    await run('6','[data-tab=templates].active');
    assert.equal((await read('模板')).facts.find(fact=>fact.text==='当前面板').note,'模板');
  },
  async gelfigure({f,run,read}){
    await run('btnHelp','#helpDlg');
    await f.locator('#btnHelpClose').click();
    await run('btnDemo','#preview svg');
    await read('demo_gel.tif','个加样孔','条泳道');
  },
  async blotfigure({f,run,read}){
    await run('btnHelp','#helpDlg');
    await f.locator('#btnHelpClose').click();
    await run('btnDemo','#galleryDone');
    await f.locator('#tourOk').click();
    await f.locator('#galleryDone').click();
    await f.locator('#pieceList .pc-blot').nth(1).click();
    await f.locator('#pieceList .pc-blot').first().click();
    await f.locator('#next2').click();
    await f.locator('#secRows.open').waitFor();
    await f.locator('#preview svg').first().waitFor();
    const rows=await f.locator('body').evaluate(()=>window.BApp.S.rows.filter(row=>!row.hidden).length);
    assert.ok(rows>0);
    await read('张原图','出图 '+rows+' 行');
  }
};

async function exercise(fixture,browser,id) {
  const page=await browser.newPage({viewport:{width:1640,height:1000},locale:'zh-CN',serviceWorkers:'block'});
  const f=page.frameLocator('iframe:not([inert])'), input=page.locator('.ask form textarea');
  const arrival=page.locator('.ask .chat-arrival[role=status]');
  const errors=[], performed=[];
  let active=id;
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==fixture.origin){errors.push(url.origin);return route.abort();}
    return route.continue();
  });
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },live?{...fixture.settings,baseUrl:process.env.BP_PI_URL,model:process.env.BP_PI_MODEL}:fixture.settings);
  async function submit(text) {
    await page.locator('.ask .say[aria-busy=false]').waitFor({state:'attached'});
    const before=fixture.requests.length;
    const turns=page.locator('.ask .turn'), current=turns.nth(await turns.count());
    await input.fill(text);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===fixture.origin+'/__bp/pi',{timeout:live?60000:15000}),
      input.press('Enter')
    ]);
    const result=await response.json();
    assert.ok(response.ok(),result.error);
    await current.waitFor();
    const body=response.request().postDataJSON();
    assert.equal(body.settings.provider,'local');
    assert.equal(fixture.requests.length,before+(live?0:1));
    const request=live?body:fixture.requests[before];
    assert.equal(request.text,text);
    assert.equal(request.tool,active);
    assert.ok(request.page.subject.trim());
    assert.equal(request.page.busy,false);
    if(!live){
      assert.deepEqual(request.page,body.page);
      assert.deepEqual(request.actions,body.actions);
    }
    return {current,request,result};
  }
  async function read(...expected) {
    for(const value of expected)await page.locator('.ask .subject,.ask .facts,.ask .say').filter({hasText:value}).first().waitFor();
    await page.locator('.ask .say[aria-busy=false]').waitFor({state:'attached'});
    const subject=await page.locator('.ask .subject').textContent();
    assert.ok(subject.trim());
    const {current,request,result}=await submit(live?'结果':'当前状态');
    assert.equal(result.kind,'read');
    assert.deepEqual(result.page,request.page);
    assert.equal(request.page.subject,subject);
    await current.filter({hasText:subject}).waitFor();
    const reply=await current.innerText();
    for(const value of [subject,...expected]){
      assert.ok(JSON.stringify(request.page).includes(value),value+' 未到达本机 Pi');
      assert.ok(reply.includes(value),reply);
    }
    assert.ok(request.actions.some(a=>a.id.startsWith('tool:')),'没有页内命令');
    return request.page;
  }
  async function run(command,target,prompt) {
    const effect=typeof target==='string'?f.locator(target).first():target;
    async function propose(){
      const actionId=live?command:'tool:'+command;
      const {current,request,result}=await submit(live?prompt:'执行 '+command);
      const action=request.actions.find(a=>a.id===actionId);
      assert.ok(action,'操作不在本页清单中 '+command);
      assert.equal(result.kind,'propose');
      assert.equal(result.id,actionId);
      await current.getByRole('button',{name:'确认执行'}).waitFor();
      assert.ok((await current.innerText()).includes(action.label),await current.innerText());
      if(effect)assert.equal(await effect.isVisible(),false,command+' 在确认前已执行');
      return current;
    }
    if(!live&&!performed.length){
      const first=await propose();
      await first.getByRole('button',{name:'取消',exact:true}).click();
      await first.getByRole('button',{name:'确认执行'}).waitFor({state:'hidden'});
      assert.equal(await effect.isVisible(),false,command+' 取消后仍然执行');
    }
    const next=await propose(), confirm=next.getByRole('button',{name:'确认执行'});
    await confirm.click();
    await confirm.waitFor({state:'hidden'});
    const reply=new URL(page.url()).searchParams.get('tool')===active?next:arrival;
    assert.doesNotMatch(await reply.innerText(),/页面或可用操作已经变化|没有这个操作|操作未完成|暂时不能/);
    if(effect)await effect.waitFor();
    performed.push(command);
  }
  async function transfer(command,to,message){
    // Confirm in Pi, then decline in the tool's own file transfer prompt.
    // No destination iframe may exist until both confirmations succeeded.
    for(const accept of [false,true]){
      const dialogs=[];
      const handle=dialog=>{
        dialogs.push(dialog.message());
        return accept && dialog.type()==='confirm' && message.test(dialog.message())
          ? dialog.accept() : dialog.dismiss();
      };
      page.on('dialog',handle);
      try {await run(command,null);}
      finally {page.off('dialog',handle);}
      assert.equal(dialogs.length,1);
      assert.match(dialogs[0],message);
      if(!accept)assert.equal(await page.locator('iframe').count(),1);
    }
    await page.waitForURL('**/?tool='+to);
    active=to;
    await arrival.waitFor();
    const receipt=await arrival.innerText();
    assert.equal(await page.locator('.ask .turn').count(),0);
    const firstRequest=fixture.requests.length;
    if(to==='sigcurve'){
      const csv=f.getByText(/_summary\.csv/).first();
      await csv.waitFor();
      const name=(await csv.textContent()).match(/[\w.-]+_summary\.csv/)[0];
      assert.ok(receipt.includes(name),receipt);
      assert.match(receipt,/导入预览/);
      const preview=await read(name,'导入预览','尚未应用');
      assert.equal(preview.subject,name);
      assert.deepEqual(fixture.requests.at(-1).actions.filter(a=>a.id.startsWith('tool:')).map(a=>a.id),['tool:cancel-import']);
      await run('cancel-import',null);
      await csv.waitFor({state:'hidden'});
      await read('Kinase Inhibitor IC50 Dose-Response');
    }else{
      await f.getByTestId('stage').waitFor();
      assert.match(receipt,/已放入组图画板.*\.png/);
      assert.ok(await f.locator('body').evaluate(()=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type==='linked_panel')));
      await read('已选 1 个对象');
    }
    // No sender command should appear on the destination page.
    assert.ok(!fixture.requests.at(-1).actions.some(a=>a.id==='tool:'+command));
    assert.equal(fixture.requests[firstRequest].history?.length??0,0);
    assert.ok(!JSON.stringify(fixture.requests[firstRequest]).includes('执行 '+command));
    // The delayed result belongs to the original question, even after navigation.
    await page.locator('.bp-return').click();
    await page.locator('.bp-home [data-tool="'+id+'"]').click();
    const original=page.locator('.ask .turn').last();
    await original.locator('.mine').filter({hasText:'执行 '+command}).waitFor();
    assert.ok((await original.locator('.chat-reply').innerText()).includes(receipt));
    assert.equal(await arrival.count(),0);
  }
  try {
    await page.goto(fixture.origin+'/?tool='+id);
    await input.waitFor();
    if(id==='pstash'){
      await f.getByRole('button',{name:/Skip tour|跳过导览/}).click();
      await page.locator('.ask .say').filter({hasText:'切换视图'}).waitFor();
    }
    if(id==='cytoscape'){
      await f.getByTestId('onboarding-welcome-skip').click();
      await f.getByTestId('onboarding-welcome-dialog').waitFor({state:'detached'});
      await page.locator('.ask .say').filter({hasText:'可导入本地文件'}).waitFor();
    }
    if(id==='molstar')await f.locator('.msp-viewport canvas').first().waitFor();
    if(id==='scidigitizer')await f.locator('#workbench-demo:enabled').waitFor();
    if(live){
      const [prompt,action,effect]=prompts[id];
      await run(action,effect,prompt);
      const expected=expectedAfter[id];
      if(expected)await page.locator('.ask .subject,.ask .facts').filter({hasText:expected}).first().waitFor();
      if(process.env.BP_PI_READ==='1')await read(...(expected?[expected]:[]));
      assert.deepEqual(errors,[]);
      console.log(id,'Pi + 本机模型，已确认并核对操作',prompt,action);
      return;
    }
    await read();
    await cases[id]({page,f,run,read,submit});
    await read();
    if(id==='cytocount')await transfer('send-summary','sigcurve',/CSV.*统计/);
    if(id==='pixelogy')await transfer('send-figsmith','figsmith',/PNG.*组图/);
    assert.deepEqual(errors,[]);
    console.log(id,'读取、取消、确认和操作后重新读取均通过',[...new Set(performed)].join(' / '));
  } finally {await page.close();}
}

const selection=process.argv.slice(2);
assert.deepEqual(Object.keys(cases).sort(),SHOWN.map(t=>t.id).sort());
assert.deepEqual(Object.keys(prompts).sort(),Object.keys(cases).sort());
for(const id of selection)assert.ok(Object.hasOwn(cases,id),'工具未接入 '+id);
const fixture=await startPiFixture(), failed=[];
let browser;
try {
  browser=await chromium.launch({channel:'chrome'});
  for(const id of selection.length?selection:Object.keys(cases)){
    try {await exercise(fixture,browser,id);}
    catch(e){failed.push(id);console.error(id,e);}
  }
  assert.deepEqual(failed,[]);
} finally {
  await browser?.close();
  await fixture.close();
}
