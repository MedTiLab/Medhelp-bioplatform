// Only the local provider's tool selection is scripted. Native workspaces,
// exports, SDK validation, receipts and the follow-up decisions are real.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {figureDrawing} from './figure-fixture.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const csv='Arm A,Arm B\n1,5\n2,7\n3,8\n4,12\n5,13';
const draw='新建一张左右两面板的成像流程图。左边用共聚焦显微镜图标，右边用柱状图图标，两边都用箭头连起两个有文字的方框。最后导出 SVG。';
const analyze='用这段 CSV 建表作图，然后对两组做 Welch t 检验，把结果读给我。\n'+csv;
const fixture=await startPiFixture({respond({input}){
  const previous=input.history?.at(-1)?.text??'';
  if(input.text===draw){
    if(previous.startsWith('figure_draw'))return {name:'figure_export',args:{format:'svg'}};
    if(previous.startsWith('figure_icons'))return {name:'figure_draw',args:{...figureDrawing,continueTask:true}};
    return {name:'figure_icons',args:{query:'confocal microscope',limit:2,continueTask:true}};
  }
  if(input.text===analyze){
    if(previous.startsWith('stats_analyze'))return {name:'stats_read_data',args:{}};
    if(previous.startsWith('stats_plot_table'))return {name:'stats_analyze',args:{method:'welch_t',continueTask:true}};
    return {name:'stats_plot_table',args:{table:input.text.split('\n').slice(1).join('\n'),name:'Trial Δ',continueTask:true}};
  }
}});
let browser;
try{
  browser=await chromium.launch({channel:'chrome'});
  for(const tool of ['figsmith','sigcurve']){
    const page=await browser.newPage({viewport:{width:1540,height:960},locale:'zh-CN',serviceWorkers:'block'});
    page.setDefaultTimeout(15000);
    const errors=[],downloads=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>{errors.push(d.message());void d.dismiss();});
    page.on('download',d=>downloads.push(d));
    await page.addInitScript(settings=>{
      if(window!==top)return;
      localStorage.setItem('bioplatform:agent',JSON.stringify({...settings,access:'direct',mcp:false}));
      window.approvals=0;
      new MutationObserver(()=>{if(document.querySelector('.bp-confirm'))window.approvals++;})
        .observe(document,{subtree:true,childList:true});
    },fixture.settings);
    await page.goto(fixture.origin+'/?tool='+tool);
    const ask=page.locator('.ask'), input=ask.locator('form textarea'), receipt=ask.locator('.chat-receipt');
    const frame=page.frameLocator('iframe:not([inert])');
    const figure=tool==='figsmith';
    const question=figure?draw:analyze;
    const names=figure?['figure_icons','figure_draw','figure_export']:['stats_plot_table','stats_analyze','stats_read_data'];
    await input.fill(question);
    await ask.locator('.say[aria-busy=false]').waitFor({state:'attached'});
    const start=fixture.requests.length;
    await input.press('Enter');
    try{
      await receipt.nth(2).waitFor();
      await ask.locator('.chat-stop').waitFor({state:'detached'});
      const sent=fixture.requests.slice(start);
      assert.equal(sent.length,3);
      for(const [i,name] of names.entries()){
        assert.equal(sent[i].text,question);
        assert.ok(sent[i].page.content.length>20);
        assert.ok(fixture.payloads[start+i].tools.some(t=>t.function.name===name));
        const summary=await receipt.nth(i).locator('summary').innerText();
        assert.ok(summary.includes(name)&&summary.includes('已返回'),summary);
      }
      assert.equal(await page.evaluate(()=>window.approvals),0);
      await page.waitForFunction(()=>document.querySelector('.chat-preview')?.naturalWidth>100);
      if(figure){
        assert.match(sent[1].history.at(-1).text,/fs_studio_confocal_microscope/);
        const doc=sent[2].page.details;
        assert.equal(doc.title,figureDrawing.new.title);
        assert.equal(doc.objects.filter(o=>o.type.startsWith('panel ')).length,2);
        assert.equal(doc.objects.filter(o=>o.type==='connector').length,2);
        assert.equal(doc.objects.filter(o=>o.type==='icon').length,2);
        assert.equal(downloads.length,1);
        const svg=await readFile(await downloads[0].path(),'utf8');
        for(const item of figureDrawing.add)if(item.text)assert.ok(svg.includes(item.text),item.text);
      }else{
        assert.deepEqual(sent[1].page.details.table.rows,[[1,5],[2,7],[3,8],[4,12],[5,13]]);
        assert.equal(sent[1].page.details.plot.sourceId,sent[1].page.details.table.id);
        const {result}=sent[2].page.details;
        assert.equal(result.method,'welch_t');
        assert.ok((await ask.locator('.chat-reply').nth(1).innerText()).includes(String(result.pValue)));
        const details=JSON.parse(await receipt.nth(2).locator('pre').last().textContent());
        assert.deepEqual(details.analyses[0].result,result);
        await frame.getByTestId('analysis-view').filter({hasText:/Welch/}).waitFor();
        console.log('统计引擎和助手回执一致，p =',result.pValue);
      }
      assert.deepEqual(errors,[]);
      console.log(tool,'助手收到自然语言并自动完成',names.join(' → '),'，没有提示确认。');
    }catch(e){
      console.error((await ask.innerText()).slice(-1200),errors);
      throw e;
    }finally{await page.close();}
  }
}finally{await browser?.close();await fixture.close();}
