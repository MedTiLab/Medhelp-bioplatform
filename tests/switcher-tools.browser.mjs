import {ask,localCommands} from './static-browser.mjs';
// Reads only upstream examples and synthetic fixtures in an isolated browser.
// Usage: node tests/switcher-tools.browser.mjs [bondsmith cytoscape]
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {preview} from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import {serveOptions} from '../app/preview.mjs';

const root=path.dirname(import.meta.dirname);
async function captureTransfer(page) {
  // Listen at the real handoff boundary without substituting a mock receiver.
  await page.evaluate(()=>{
    const host=window.bioplatform, give=host.give.bind(host);
    window.transfers=[];
    host.give=async(id,files)=>{
      window.transfers.push({id,name:files[0].name,bytes:Array.from(files[0].bytes)});
      return give(id,files);
    };
  });
}
async function confirmed(page,command) {
  page.once('dialog',d=>d.dismiss());
  assert.match(await ask(page,command),/取消/);
  assert.equal(await page.evaluate(()=>window.transfers.length),0);
  page.once('dialog',d=>d.accept());
  return ask(page,command);
}
const cases={
  async bondsmith(page,f){
    await f.locator('.study-filename').waitFor();
    await page.locator('.ask').getByText(/C9H8O4/).first().waitFor();
    assert.match(await ask(page,'分子式是什么'),/C9H8O4.*180\.042259/);
    assert.match(await ask(page,'打开谱图'),/谱图/);
    await f.locator('.mode-tab:nth-child(1)').click();
    await captureTransfer(page);
    assert.match(await confirmed(page,'发到组图'),/已放入组图画板.*\.svg/);
    const figure=page.frameLocator('iframe[title="组图"]:not([inert])');
    await figure.getByTestId('ribbon-export-btn').waitFor();
    assert.ok(await figure.locator('body').evaluate(()=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type==='icon')));
    const sent=await page.evaluate(()=>window.transfers[0]);
    assert.equal(sent.id,'figsmith');
    // Call the original binding on a separate instance of the Rust release,
    // using the exact parameters of exportOpenInFigsmith in upstream client.ts.
    const engine=await import('../.cache/build/bondsmith/wasm/bondsmith_wasm.js');
    engine.initSync({module:await fs.readFile(path.join(root,'.cache/build/bondsmith/wasm/bondsmith_wasm_bg.wasm'))});
    const svg=JSON.parse(engine.dispatch_json('export_payload_bytes',JSON.stringify({
      kind:'structure',format:'svg',transparentBg:true,outlineText:false,dpi:600
    })));
    const bytes=Buffer.from(svg.bytes_base64,'base64');
    assert.ok(Buffer.from(sent.bytes).equals(bytes),'转交给组图的 SVG 不同于引擎直接导出的文件');
    console.log('SVG',sent.name,bytes.length,'字节，与独立 WASM 引擎一致');
  },
  async cytoscape(page,f){
    const skip=f.getByTestId('onboarding-welcome-skip');
    await skip.click();
    await ask(page,'打开文件');
    await f.getByTestId('file-upload-dropzone').locator('input[type=file]').setInputFiles({
      name:'links.sif',mimeType:'text/plain',buffer:Buffer.from('Alpha edge Bravo\nBravo edge Charlie\n')
    });
    await page.locator('.ask').getByText('links.sif',{exact:true}).waitFor();
    const info=await ask(page,'当前结果');
    assert.match(info,/节点 3/);assert.match(info,/边 2/);
    await ask(page,'导出网络图像');
    await f.getByText('透明背景',{exact:true}).first().waitFor();
  }
};

const server=process.env.BP_BASE?null:await preview(serveOptions(0,path.join(root,'dist/app')));
const origin=process.env.BP_BASE??'http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({channel:'chrome'});
const selection=process.argv.slice(2);
try{
  for(const id of selection.length?selection:Object.keys(cases)){
    const page=await browser.newPage({viewport:{width:1512,height:980},locale:'zh-CN',serviceWorkers:'block'});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text().slice(0,200))});
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(!url.protocol.startsWith('http')||url.origin===origin) return r.continue();
      errors.push('外部请求 '+url.origin+url.pathname);
      return r.abort();
    });
    try{
      await localCommands(page);
      await page.goto(origin+'/?tool='+id);
      const f=page.frameLocator('iframe[src*="/'+id+'/"]');
      await f.locator('bp-tools').first().waitFor({state:'attached'});
      await page.locator('.ask form textarea').waitFor();
      await cases[id](page,f);
      assert.deepEqual(errors,[]);
      console.log(id,'通过');
    }catch(err){
      console.error(id,err.message.slice(0,780),errors.slice(0,3));
      process.exitCode=1;
    }finally{await page.close()}
  }
} finally {await browser.close();await server?.close()}
