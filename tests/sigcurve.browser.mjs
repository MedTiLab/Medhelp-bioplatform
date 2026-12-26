import {localCommands} from './static-browser.mjs';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import {ask} from './static-browser.mjs';
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const [dest,id] of [['组图','figsmith'],['拼图','figsmith']]){
    const page=await browser.newPage({viewport:{width:1512,height:950}});
    page.setDefaultTimeout(18000);
    await localCommands(page);
    await page.goto((process.env.BP_BASE??'http://127.0.0.1:5281')+'/?tool=sigcurve');
    await page.locator('.ask form textarea').waitFor();
    await page.evaluate(()=>{
      const host=window.bioplatform,give=host.give;
      window.receipts=[];
      host.give=async(to,files)=>{
        const result=await give.call(host,to,files);
        window.receipts.push({to,result,name:files[0].name,svg:new TextDecoder().decode(files[0].bytes).includes('<svg')});
        return result;
      };
    });
    page.once('dialog',d=>d.dismiss());
    assert.match(await ask(page,'送到'+dest),/未确认|取消/);
    assert.deepEqual(await page.evaluate(()=>window.receipts),[]);
    page.once('dialog',d=>d.accept());
    await page.locator('.ask form textarea').fill('送到'+dest);
    await page.locator('.ask form textarea').press('Enter');
    await page.waitForFunction(()=>window.receipts.length===1);
    const [receipt]=await page.evaluate(()=>window.receipts);
    assert.equal(receipt.to,id);assert.ok(receipt.svg);assert.ok(receipt.result);
    const target=page.frameLocator('iframe[title="组图"]:not([inert])');
    await target.locator('bp-tools').waitFor({state:'attached'});
    console.log(receipt, (await target.locator('body').innerText()).slice(0,100));
    await page.close();
  }
} finally { await browser.close(); }
