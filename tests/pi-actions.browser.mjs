// node tests/pi-actions.browser.mjs [sigcurve flowcyto figsmith]
// BP_PI_LIVE=1 enables the configured local model with fixed prompts instead of the local model fixture.
// Check the result table, active sample and editor state in fresh profiles.
import assert from 'node:assert/strict';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const live=process.env.BP_PI_LIVE==='1';
const prompts={
  'error-sem':'请把误差线改为 SEM',
  descriptive:'对这两组数据做描述性统计',
  'demo:cycle':'请打开细胞周期的示例',
  'new-plate':'请新建一张组图',
  'show-grid':'显示网格',
  'hide-grid':'隐藏网格'
};

const cases={
  async sigcurve({f,read,run}){
    const start=await read('已收敛');
    assert.ok(start.facts.some(f=>f.text==='误差线' && f.note==='SD'));
    await run('error-sem');
    await f.getByText('散点 + SEM',{exact:true}).first().waitFor();
    const changed=await read('SEM');
    assert.ok(changed.facts.some(f=>f.text==='误差线' && f.note==='SEM'));
    await run('descriptive');
    const rows=f.locator('tr:visible').filter({hasText:/Compound [AB] \(/});
    await rows.nth(1).waitFor();
    const result=await read('已完成');
    assert.ok(result.facts.some(f=>f.text==='计算描述统计' && f.note==='已完成'));
    assert.equal(await rows.count(),2);
    for(const row of await rows.allInnerTexts()){
      const [name,n,mean,sd]=row.split('\t');
      const line=result.summary.find(s=>s.includes(name));
      assert.ok(line?.includes('n = '+parseInt(n,10)),row);
      assert.ok(line.includes(mean+' ± '+sd+' SD'),line);
    }
  },
  async flowcyto({f,read,run}){
    async function sample(name,count){
      await f.getByText(name,{exact:true}).first().waitFor();
      await f.getByText('正在分析全部 '+count).first().waitFor();
      const status=await read(name);
      assert.ok(status.facts.some(f=>f.text===name && f.note===count+' 个事件'));
      return status;
    }
    const before=await sample('Healthy Donor 1','12,000');
    await run('demo:cycle');
    const next=await sample('CellCycle PI CFSE','6,000');
    assert.notEqual(next.subject,before.subject);
    assert.doesNotMatch(JSON.stringify(next),/Healthy Donor 1|12,000/);
    assert.match(next.summary.join(' '),/6,000 个事件/);
  },
  async figsmith({f,read,run}){
    await run('new-plate');
    await f.getByTestId('stage').waitFor();
    const body=f.locator('body');
    const grid=()=>body.evaluate(()=>window.__figsmith.studio.get().showGrid);
    for(const show of [true,true,false,false]){
      await run(show?'show-grid':'hide-grid');
      const state=show?'已显示':'已隐藏';
      const current=await read(state);
      assert.equal(await grid(),show);
      assert.ok(current.facts.some(f=>f.text==='网格' && f.note===state));
    }
  }
};

async function exercise(fixture,browser,id){
  const page=await browser.newPage({viewport:{width:1640,height:1000},locale:'zh-CN',serviceWorkers:'block'});
  const f=page.frameLocator('iframe:not([inert])'), input=page.locator('.ask form textarea');
  const errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const origin=new URL(route.request().url()).origin;
    if(origin===fixture.origin)return route.continue();
    errors.push(origin);
    return route.abort();
  });
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },live?{...fixture.settings,baseUrl:process.env.BP_PI_URL,model:process.env.BP_PI_MODEL}:fixture.settings);

  async function send(text){
    await page.locator('.ask .say[aria-busy=false]').waitFor({state:'attached'});
    const turns=page.locator('.ask .turn'), current=turns.nth(await turns.count());
    const index=fixture.requests.length;
    await input.fill(text);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===fixture.origin+'/__bp/pi',{timeout:live?60000:15000}),input.press('Enter')
    ]);
    const result=await response.json();
    assert.ok(response.ok(),result.error);
    const request=live?response.request().postDataJSON():fixture.requests[index];
    assert.equal(fixture.requests.length,index+(live?0:1));
    if(live)assert.equal(request.settings.provider,'local');
    assert.equal(request.tool,id);
    assert.equal(request.text,text);
    assert.equal(request.page.busy,false);
    return {current,request,result};
  }
  async function read(expected){
    await page.locator('.ask .facts').filter({hasText:expected}).waitFor();
    const {current,request,result}=await send('当前状态');
    assert.equal(result.kind,'read');
    assert.deepEqual(result.page,request.page);
    await current.filter({hasText:expected}).waitFor();
    return request.page;
  }
  async function run(action){
    const {current,request,result}=await send(live?prompts[action]:'执行 '+action);
    assert.equal(result.kind,'propose');
    assert.equal(result.id,'tool:'+action);
    assert.ok(request.actions.some(a=>a.id===result.id));
    const button=current.getByRole('button',{name:'确认执行'});
    await button.click();
    await button.waitFor({state:'hidden'});
    assert.doesNotMatch(await current.innerText(),/页面或可用操作已经变化|没有这个操作|操作未完成|暂时不能/);
  }
  try {
    await page.goto(fixture.origin+'/?tool='+id);
    await input.waitFor();
    await cases[id]({f,read,run});
    assert.deepEqual(errors,[]);
    console.log(id,live?'Pi + 本机模型':'Pi','专项操作及回读通过');
  } finally { await page.close(); }
}

const selection=process.argv.slice(2);
for(const id of selection)assert.ok(Object.hasOwn(cases,id),'没有此专项测试 '+id);
const fixture=await startPiFixture();
let browser;
try {
  browser=await chromium.launch({channel:'chrome'});
  for(const id of selection.length?selection:Object.keys(cases))await exercise(fixture,browser,id);
} finally {
  await browser?.close();
  await fixture.close();
}
