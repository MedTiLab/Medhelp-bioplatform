// Use the cached unmodified app or specify its dist directory with FIGSMITH_ORIGINAL.
import assert from 'node:assert/strict';
import path from 'node:path';
import { compare, ask } from './static-browser.mjs';

const root = path.dirname(import.meta.dirname);
const original = process.env.FIGSMITH_ORIGINAL ?? path.join(root, '.cache/baselines/figsmith');
await compare('figsmith', original, async ({page, app, integrated, capture, downloads}) => {
  await app.getByTestId('app-header').waitFor();
  await app.getByTestId('showcase-card-cart-synapse').locator('img').waitFor({timeout:45000});
  await capture('home');
  const url = new URL(page.url());
  url.searchParams.set('template','cart-synapse');
  await page.goto(url.href);
  await app.getByTestId('app-header').waitFor();
  const frame = integrated ? page.frames().find(f=>f.url().includes('/figsmith/index.html')) : page.mainFrame();
  await app.getByTestId('stage').waitFor();
  await frame.waitForFunction(() => window.__figsmith?.wasm?.getState().status === 'ready', null, {timeout:45000});
  const info = await frame.evaluate(() => window.__figsmith.wasm.getState());
  assert.equal(info.hasFonts,true);
  assert.ok(info.loadedPacks && info.loadedIcons);
  console.log('WASM', info.loadedPacks, info.loadedIcons);
  await frame.evaluate(() => {
    window.files = {};
    window.showSaveFilePicker = async ({suggestedName: name}) => ({
      name, getFile:async()=>new File([],name),
      createWritable:async()=>({write: async blob => {
        window.files[name.split('.').pop()] = await new Promise(resolve=>{
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(blob);
        });
      },close:async()=>{}})
    });
  });
  await frame.waitForFunction(() => window.__figsmith.renderer?.stats.frames > 0);
  await capture('studio');
  await app.getByTestId('ribbon-export-btn').click();
  await app.getByTestId('export-hub-dialog').waitFor();
  for (const ext of ['svg','png','pdf','figsmith','figsmithz']) {
    if(ext === 'figsmith') await app.getByTestId('export-hub-tab-archive').click();
    await app.getByTestId('export-btn-'+ext).click();
    await frame.waitForFunction(k=>window.files[k],ext,{timeout:15000}).catch(async e=>{
      console.log('未导出',ext,await app.getByTestId('export-hub-feedback').allTextContents());
      throw e;
    });
    const out = Buffer.from(await frame.evaluate(k=>window.files[k],ext),'base64');
    assert.ok(out.length>250);
    console.log(ext,out.length);
    downloads[ext]=out;
    await (await import('node:fs/promises')).writeFile(path.join(root,'test-results/figsmith', (integrated?'app':'upstream')+'.'+ext),out);
  }
  if (!integrated) return;
  await page.keyboard.press('Escape');
  await app.getByTestId('export-hub-dialog').waitFor({state:'hidden'});
  await page.locator('.ask .menu button[aria-label="更多"]').click();
  await page.getByRole('menuitem',{name:'FigSmith Copilot'}).click();
  const drawer = app.getByTestId('personal-ai-drawer');
  await drawer.getByRole('button',{name:'关闭 Copilot'}).click();
  await drawer.waitFor({state:'hidden'});
  await app.getByTestId('header-guidebook-btn').click();
  await app.getByText('三分钟快速上手',{exact:true}).first().waitFor();
  await app.getByRole('button',{name:'关闭操作手册'}).click();
  console.log('原生 Copilot 和中文操作手册均可打开及关闭。');
  await page.getByRole('button',{name:'收起助手'}).click();
  await page.locator('.ask').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'打开助手'}).click();
  await page.locator('.ask').waitFor();
  for (const sentence of ['新建组图','画板多大','插入矩形','显示标尺','显示网格','检查结果','撤销','适合窗口']) {
    console.log(sentence,await ask(page,sentence));
  }
  for (const ext of ['svg','png']) {
    const result=await page.evaluate(async ({ext,data})=>window.bioplatform.give('figsmith',[{name:'Sample 1.'+ext,bytes:Uint8Array.from(atob(data),c=>c.charCodeAt(0))}]),{ext,data:downloads[ext].toString('base64')});
    assert.match(result,/已放入/);
    assert.ok(await frame.evaluate(ext=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type===(ext==='svg'?'icon':'linked_panel')),ext));
    console.log(result);
  }
  await capture('received');
  for (const width of [1180,1280,1512,1920]) {
    await page.setViewportSize({width,height:900});
    for (const open of [true,false]) {
      await page.locator('.ask').waitFor({state:open?'visible':'hidden'});
      await capture(width+'-'+open);
      assert.ok(await app.getByTestId('app-header').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (open) await page.getByRole('button',{name:'收起助手'}).click();
      else await page.getByRole('button',{name:'打开助手'}).click();
    }
  }
}, {width:1440,height:900});
