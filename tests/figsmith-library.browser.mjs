import {localCommands} from './static-browser.mjs';
// The 7 GB local release is deliberately not a requirement for regular builds or baseline tests.
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {preview} from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import {libraryPlugin} from '../app/figsmith/library.mjs';
import {ask} from './static-browser.mjs';

const port=Number(process.env.LIBRARY_TEST_PORT ?? 35182);
const root=path.dirname(import.meta.dirname), origin='http://127.0.0.1:'+port;
const server=await preview({plugins:[libraryPlugin(port)],configFile:false,root:path.join(root,'app'),
  build:{outDir:path.join(root,'dist/app')},preview:{host:'127.0.0.1',port,strictPort:true}});
const browser=await chromium.launch({channel:'chrome'});
try {
  const service=origin+'/__bp/library';
  assert.equal((await fetch(service+'/search',{headers:{Origin:'https://example.com'}})).status,403);
  assert.equal((await fetch(service+'/asset/no-such-file')).status,404);
  assert.equal((await fetch(service+'/asset/not%2Fa%2Ffile')).status,404);
  const page=await browser.newPage({viewport:{width:1512,height:900},serviceWorkers:'block'});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/*',r=>{
    const url=r.request().url();
    if(url.startsWith(service))requests.push(url);
    if(new URL(url).origin===origin)return r.continue();
    errors.push(url);return r.abort();
  });
  await localCommands(page);
  await page.goto(origin+'/?tool=figsmith');
  const app=page.frameLocator('iframe[src*="/figsmith/"]');
  await app.getByTestId('app-header').waitFor();
  await ask(page,'新建组图');
  await app.getByTestId('stage').waitFor();
  const frame=page.frames().find(f=>f.url().includes('/figsmith/index.html'));
  assert.equal(requests.length,0);
  for(const [id,type] of [['BIO-000080db473b','icon'],['HPB-PMC10481454-Fig1','linked_panel']]){
    await ask(page,'打开素材库');
    await app.getByText('本机医学素材库',{exact:true}).click();
    await app.getByLabel('搜索本机医学素材').fill(id);
    await app.locator('.bp-material-footer summary').filter({hasText:id}).waitFor();
    await page.screenshot({path:path.join(root,'test-results/figsmith','local-'+type+'.png')});
    await app.getByText('带署名放入画板').click();
    await app.getByTestId('library-dialog').waitFor({state:'hidden',timeout:6000}).catch(async e=>{
      console.log(await app.locator('body').innerText().then(s=>s.slice(-800)),errors);throw e;
    });
    const credit=await frame.evaluate(({id,type})=>{
      const {nodes,attribution}=window.__figsmith.doc();
      if(Object.values(nodes).some(n=>n.type===type&&n.creditIds.includes('medical_'+id)))return attribution['medical_'+id];
    },{id,type});
    assert.equal(credit?.spdx,'CC-BY-4.0');
    assert.ok(credit.author && credit.source_url && credit.notice.includes(id));
    console.log(id,type,credit.author,credit.spdx);
    await ask(page,'撤销');
    assert.deepEqual(await frame.evaluate(()=>Object.keys(window.__figsmith.doc().attribution)),[]);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close();}
