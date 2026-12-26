import {ask,localCommands} from './static-browser.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {preview} from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
const root=path.dirname(import.meta.dirname);
const args=process.argv.slice(2);
const id='molstar';
for(const arg of args)assert.ok(arg==='--compare'||arg===id,'未知参数 '+arg);
const browser=await chromium.launch({channel:'chrome'});

async function molstar({frame,page,save,upstream,record}){
  const pdb=[
    'HEADER    SYNTHETIC WATER',
    'HETATM    1  O   HOH A   1      10.000  10.000  10.000  1.00 20.00           O',
    'HETATM    2  H1  HOH A   1      10.960  10.000  10.000  1.00 20.00           H',
    'HETATM    3  H2  HOH A   1       9.760  10.930  10.000  1.00 20.00           H',
    'CONECT    1    2    3','END','',
  ].join('\n');
  await frame.waitForFunction(()=>!!window.bpViewer?.plugin?.canvas3d);
  const home=frame.locator('.msp-left-panel-controls-buttons button').first();
  await home.click();
  await home.click();
  const file={name:'水.pdb',mimeType:'chemical/x-pdb',buffer:Buffer.from(pdb)};
  if(upstream){
    await frame.getByText('Open Files',{exact:true}).click();
    await frame.locator('input[type=file][multiple]').first().setInputFiles(file);
  }else{
    const [picker,reply]=await Promise.all([page.waitForEvent('filechooser'),ask(page,'打开文件')]);
    console.log(reply);
    await picker.setFiles(file);
  }
  await frame.getByText('水.pdb',{exact:true}).first().waitFor();
  await save('open');
  await frame.getByText(upstream?'Apply':'应用',{exact:true}).last().click();
  await frame.waitForFunction(()=>window.bpViewer.plugin.managers.structure.hierarchy.current.structures.length===1);
  await frame.evaluate(()=>window.bpViewer.plugin.managers.camera.reset());
  await page.waitForTimeout(750);
  await save('pdb');
  if(!upstream){
    const result=await ask(page,'当前结果');
    assert.match(result,/已载入结构 1\n结构元素 3/);
    console.log(result);
  }
  const download=page.waitForEvent('download');
  if(upstream)await frame.evaluate(()=>window.bpViewer.plugin.helpers.viewportScreenshot.download());
  else await ask(page,'导出 PNG');
  const png=await download;
  assert.match(png.suggestedFilename(),/\.png/i);
  const bytes=await readFile(await png.path());
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  await record('water.png',bytes);
  if(upstream)return;
  page.once('dialog',d=>d.dismiss());
  assert.match(await ask(page,'送到组图'),/取消/);
  page.once('dialog',d=>d.accept());
  assert.match(await ask(page,'送到组图'),/已放入组图画板.*png/);
  const board=page.frameLocator('iframe[title="组图"]');
  await board.getByTestId('stage').waitFor();
  assert.ok(await board.locator('body').evaluate(()=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type==='linked_panel')));
  await save('figsmith');
}

async function exercise(output,upstream){
  const dir=upstream?path.join(root,'vendor/packages/molstar/node_modules/molstar/build/viewer'):path.join(root,'dist/app');
  const label=upstream?'upstream':'app';
  const server=await preview({configFile:false,root:path.join(root,'app'),build:{outDir:dir},
    preview:{host:'127.0.0.1',port:0,headers:{'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}}});
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  // The shell takes 340 px on the right and 40 px above the viewer.
  // Mol* exports the viewport itself, so compare equal inner dimensions.
  const page=await browser.newPage({viewport:{width:upstream?1172:1512,height:upstream?950:990},locale:'zh-CN',serviceWorkers:'block'});
  const errors=[],files={};
  page.setDefaultTimeout(15000);
  const save=name=>page.screenshot({path:path.join(output,label+'-'+name+'.png'),animations:'disabled'});
  async function record(name,data){
    files[name]=Buffer.from(data);
    await writeFile(path.join(output,label+'-'+name),data);
    console.log(label,name,files[name].length);
  }
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(m.type()!=='error')return;
    if(upstream&&m.text()==='Permissions policy violation: unload is not allowed in this document.')return;
    errors.push(m.text());
  });
  let frame;
  try{
    await page.route('**/*',r=>{
      if(new URL(r.request().url()).origin===origin) return r.continue();
      // Original Mol* starts by listing a public cloud workspace. Do not make this network request.
      if(upstream&&r.request().url()==='https://webchem.ncbr.muni.cz/molstar-state/list'){
        return r.fulfill({json:[],headers:{'Access-Control-Allow-Origin':'*'}});
      }
      errors.push(r.request().url());
      return r.abort();
    });
    await page.clock.setFixedTime(new Date('2026-12-24T09:00:00Z'));
    await page.addInitScript(original=>{
      let seed=173;
      Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      if(original)window.addEventListener('molstarViewerCreated',e=>window.bpViewer=e.detail.viewer);
    },upstream);
    if(!upstream)await localCommands(page);
    await page.goto(origin+(upstream?'/':'/?tool='+id));
    if(upstream)frame=page.mainFrame();
    else{
      await page.locator('.ask').waitFor();
      frame=page.frames().find(f=>f.url().includes('/'+id+'/'));
      await frame.locator('bp-tools').waitFor({state:'attached'});
      await page.getByRole('button',{name:'返回首页',exact:true}).waitFor({state:'visible'});
    }
    assert.deepEqual(await frame.evaluate(()=>[innerWidth,innerHeight]),[1172,950]);
    await molstar({frame,page,save,upstream,record});
    assert.deepEqual(errors,[]);
    return files;
  }catch(e){
    await save('error');
    console.log(errors,(await frame?.locator('body').innerText())?.slice(0,700));
    throw e;
  }finally{
    await page.close();
    await server.close();
  }
}
try{
  const output=path.join(root,'test-results',id);
  await mkdir(output,{recursive:true});
  const app=await exercise(output,false);
  if(args.includes('--compare')){
    const base=await exercise(output,true);
    for(const [name,data] of Object.entries(base)){
      assert.ok(data.equals(app[name]),id+' 导出不一致 '+name);
      console.log(name+' 与原版逐字节相同');
    }
  }
}finally{await browser.close();}
