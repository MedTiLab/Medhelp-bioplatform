import {localCommands} from './static-browser.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import { ask } from './static-browser.mjs';

const root = path.dirname(import.meta.dirname), outDir = path.join(root, 'dist/app');
const output = path.join(root,'test-results/pixelogy-handoff');
await mkdir(output, { recursive: true });
const server = await preview({ configFile: false, root: path.join(root, 'app'), build: { outDir }, preview: { host:'127.0.0.1', port:0, strictPort:true } });
let browser;
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage({viewport:{width:1680,height:970},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(45000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' && !/^WebSocket connection to 'ws:\/\/127\.0\.0\.1:478[2345]1\//.test(m.text())) errors.push(m.text());});
  await page.route('**/*',r=>{
    if (new URL(r.request().url()).origin===origin) return r.continue();
    errors.push(r.request().url());
    return r.abort();
  });
  await localCommands(page);
  await page.goto(origin+'/?tool=pixelogy');
  const pixel = page.frameLocator('iframe[title="图像"]');
  const active = page.frameLocator('iframe:not([inert])');
  const capture = target=>page.screenshot({path:path.join(output,target+'.png'),animations:'disabled'});
  for (const name of ['nih_gel_blot.tif','cmmi_ihc_hdab.png']) {
    const file = path.join(outDir,'pixelogy/samples',name);
    const hash = createHash('sha256').update(await readFile(file)).digest('hex');
    await pixel.locator('input[type=file][accept*=".ome.tiff"]').setInputFiles(file);
    await page.locator('.ask .subject').getByText(name,{exact:true}).or(page.locator('.ask .subject[title="'+name+'"]')).first().waitFor();
    await page.locator('.ask .say[aria-busy="false"]').waitFor();
    await capture(name);
    for (const target of ['凝胶图','印迹图','组图']) {
      const cmd = '送到'+target;
      page.once('dialog',d=>d.dismiss());
      assert.match(await ask(page,cmd),/取消/);
      const accept = d=>d.accept();
      page.on('dialog',accept);
      const result = await ask(page,cmd);
      page.off('dialog',accept);
      console.log(name,target,result);
      if (target==='组图') {
        assert.match(result,/已放入组图画板.*scalebar\.png/);
        await active.getByTestId('stage').waitFor();
        assert.ok(await active.locator('body').evaluate(()=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type==='linked_panel')));
      } else {
        assert.ok(result.includes(name)&&result.includes('已载入'),result);
        const hashes = await active.locator('body').evaluate(()=>window.BApp
          ? [...window.BApp.images.values()].map(img=>img.sha256) : [window.App.S.file.sha256]);
        assert.ok(hashes.includes(hash));
      }
      await capture(name+'-'+target);
      await ask(page,'打开图像');
    }
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
