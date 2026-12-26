import assert from 'node:assert/strict';
import { chromium } from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import { SHOWN } from '../app/shared/tools.ts';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root=path.dirname(import.meta.dirname);
process.chdir(root);
const quick=process.argv.includes('--quick');
const selected=process.argv.slice(2).filter(s=>!s.startsWith('--'));
const ids=selected.length?selected:SHOWN.map(t=>t.id);
for (const id of ids) if (!SHOWN.some(t=>t.id===id)) throw new Error('没有接入这个工具：'+id);
import { serveOptions } from '../app/preview.mjs';
import { createServer } from 'node:net';
async function serve(){
  const probe=createServer();
  await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return preview(serveOptions(port,path.resolve('dist/app')));
}
const server=process.env.BP_BASE?null:await serve();
const origin=process.env.BP_BASE??'http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const log=(p,s)=>fs.writeFileSync(p,JSON.stringify(s,null,2));
const failures=[];
async function inspect(id) {
  const info=SHOWN.find(t=>t.id===id);
  const dir=path.resolve('test-results/checks',id);
  if (!info || !fs.existsSync('dist/app/'+id+'/index.html')) {failures.push(id);console.error(id,'未构建');return;}
  fs.mkdirSync(dir,{recursive:true});
  const report={id,errors:[],externals:[],http:[],coverage:'仅启动页，未遍历所有操作',exports:'未比对'};
  async function check(name,run){
    const page=await browser.newPage({locale:'zh-CN',viewport:{width:1512,height:920},serviceWorkers:'block'});
    page.setDefaultTimeout(12000);
    const add=(key,text)=>{if(!report[key].includes(text) && report[key].length<30) report[key].push(text.slice(0,380));};
    page.on('pageerror',e=>add('errors',e.message));
    page.on('console',msg=>{if(msg.type()==='error' && !msg.text().includes('127.0.0.1:478')) add('errors',msg.text());});
    page.on('response',r=>{if(r.status()>=400)add('http',r.status()+' '+r.url());});
    await page.addInitScript(()=>{
      if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({mode:'commands',access:'confirm',provider:'local',model:'',baseUrl:'http://127.0.0.1:1234/v1'}));
    });
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin===origin || !u.protocol.startsWith('http'))return route.continue();
      add('externals',route.request().resourceType()+' '+u.origin+u.pathname);return route.abort();
    });
    try{
      await page.goto(origin+'/?tool='+id,{waitUntil:'domcontentloaded'});
      const f=page.frameLocator('iframe:not([inert])');
      await f.locator('bp-tools').first().waitFor({state:'attached'});
      await page.locator('.ask form textarea').waitFor({state:'attached'});
      await page.waitForTimeout(1250);
      await run(page,f);
    }catch(e){add('errors',name+' '+e.message);failures.push(id);}
    finally {await page.close();}
  }
  const scan=()=>check('启动',async(page,f)=>{
    // Let the original welcome dialog run first. Dismiss it only in the test profile.
    const dismiss={
      pstash:f.getByRole('button',{name:/^Skip tour$|^跳过导览$|^跳过引导$/i}),
      cytoscape:f.getByRole('button',{name:/explore on my own|自行探索|自由探索|自己探索/i}),
    }[id];
    if(dismiss && await dismiss.first().isVisible()) {
      await dismiss.first().click();
      await page.waitForTimeout(450);
    }
    report.home=await f.locator('body').evaluate(b=>{
      const shadow=[...b.querySelectorAll('*')].map(el=>el.shadowRoot).filter(s=>s && s.host.tagName!=='BP-TOOLS');
      const all=sel=>[b,...shadow].flatMap(el=>[...el.querySelectorAll(sel)]);
      return {
      text:(b.innerText+' '+shadow.map(root=>[...root.children].filter(n=>!['SCRIPT','STYLE'].includes(n.tagName)).map(n=>n.innerText).join(' ')).join(' ')).slice(0,900),
      canvas:all('canvas').length,buttons:all('button').length,
      width:b.scrollWidth,viewport:innerWidth,isolated:crossOriginIsolated,
      english:[...new Set(all('button,label,h1,h2,h3,[role=tab],a,[title]').filter(el=>el.getClientRects().length).map(el=>el.innerText?.trim()||el.title).filter(t=>/[A-Za-z]{3}/.test(t)))].slice(0,200),
    };});
    if(!quick)await page.screenshot({path:dir+'/home.png'});
    const back=page.getByRole('button',{name:'返回首页',exact:true});
    const home=page.locator('.bp-home');
    const original=await page.locator('iframe:not([inert])').elementHandle();
    const active=await f.locator('html').getAttribute('data-bp-theme');
    assert.ok(['light','dark'].includes(active));
    // The bar and the panel sit in the same place over every tool.
    const box=sel=>page.locator(sel).boundingBox();
    const fixed=async()=>assert.deepEqual([await back.boundingBox(),await box('.bp-bar'),await box('.bp-bar .mode-toggle'),await box('.bp-assistant')],
      [{x:8,y:5.5,width:62,height:28},{x:0,y:0,width:1512,height:40},{x:1406,y:5.5,width:28,height:28},{x:1442,y:5.5,width:62,height:28}]);
    await fixed();
    assert.deepEqual(await box('.ask'),{x:1172,y:40,width:340,height:880});
    assert.equal((await box('iframe:not([inert])')).y,40);
    await page.locator('.bp-assistant').click();
    await page.locator('.ask').waitFor({state:'hidden'});
    await fixed();
    await page.locator('.bp-assistant').click();
    await page.locator('.ask').waitFor();
    // Nothing is left of the old slot, and the tool has no second button for the same panel.
    assert.ok(await f.locator('body').evaluate(()=>[...document.querySelectorAll('bp-tools,button.ai,.headerAiBtn,.sc-toolbar-assistant-btn,.ai-toggle-btn,.ai-pill')].every(el=>!el.getClientRects().length)));
    await back.click();
    await home.getByRole('searchbox').waitFor();
    // Every tool belongs to exactly one list.
    for(const [place,title] of [['more','更多工具'],['home','常用工具']]) {
      await home.locator('.bp-links button').filter({hasText:title}).click();
      assert.deepEqual((await home.locator('[data-tool]').evaluateAll(list=>list.map(el=>el.dataset.tool))).sort(),
        SHOWN.filter(t=>t.place===place).map(t=>t.id).sort());
    }
    const other=active==='light'?'dark':'light';
    await home.locator('.bp-mode button').nth(other==='dark'?1:0).click();
    if(info.place==='more')await home.locator('.bp-links button').filter({hasText:'更多工具'}).click();
    await home.locator('[data-tool="'+id+'"]').click();
    await back.waitFor();
    assert.ok(await original.evaluate(el=>el.isConnected && !el.inert));
    await f.locator('html[data-bp-theme="'+other+'"]').waitFor({state:'attached'});
    assert.equal(await page.locator('.ask').evaluate(el=>getComputedStyle(el).colorScheme),other);
    await page.locator('.bp-bar .mode-toggle').click();
    await f.locator('html[data-bp-theme="'+active+'"]').waitFor({state:'attached'});
    report.switcher=true;
    if(!report.home.text.trim() && !report.home.canvas && !report.home.buttons)report.errors.push('启动页正文为空，需人工核验');
  });
  const responsive=()=>check('布局',async(page,f)=>{
    report.layout=[];
    for(const width of [1180,1280,1512,1920])for(const open of [true,false]){
      await page.setViewportSize({width,height:900});
      if(open!==await page.locator('.ask').isVisible()) {
        if(open) await f.locator('body').evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{metaKey:true,shiftKey:true,key:'a'})));
        else await page.locator('.bp-assistant').click();
      }
      await page.waitForTimeout(180);
      report.layout.push({width,open,visible:await page.locator('.ask').isVisible(),overflow:await f.locator('body').evaluate(b=>b.scrollWidth-innerWidth)});
      await page.screenshot({path:dir+'/'+width+(open?'-open':'-closed')+'.png'});
    }
  });
  const chat=()=>check('助手',async(page)=>{
    report.dialogue=[];
    for(const q of ['当前文件是什么','状态','有什么结果需要注意','请查看摘要','这个工具可以做什么','我想看一下帮助','搜索命令','目前有多少项']){
      await page.locator('.ask form textarea').fill(q);
      await page.locator('.ask form button').click();
      await page.locator('.turn').nth(report.dialogue.length).waitFor();
      report.dialogue.push([q,await page.locator('.turn').last().innerText()]);
    }
  });
  const exports=async()=>{
    const figure=['blotfigure','gelfigure'].includes(id);
    const [suite,...args]={
      cytoscape:['switcher-tools',id],
      bondsmith:['switcher-tools',id],
      molstar:['chem-viewers','--compare'],
    }[id] ?? [figure?'figures':id];
    const file='tests/'+suite+'.browser.mjs';
    if(!fs.existsSync(file))return;
    const fd=fs.openSync(dir+'/exports.log','w');
    const result=await new Promise(resolve=>spawn(process.execPath,[file,...args],{env:{...process.env,BP_BASE:origin,...figure?{FIGURE:id}:{}},stdio:['ignore',fd,fd],timeout:180000}).on('close',resolve));
    fs.closeSync(fd);report.check=file+' 退出码 '+result+'，详见 exports.log';
    if(figure||['molstar','biosketcher','figsmith','cytocount','scidigitizer','bondsmith'].includes(id)) report.exports=result===0?'已对照脚本覆盖的样例':'未通过，请查看 exports.log';
    if(result!==0)failures.push(id);
  };
  await Promise.all(quick?[scan()]:[scan(),responsive(),chat(),exports()]);
  if(report.errors.length || report.http.length || report.externals.length || report.layout?.some(l=>l.visible!==l.open || l.overflow>0)) failures.push(id);
  log(dir+(quick?'/quick.json':'/report.json'),report);
  console.log(id,report.switcher?'可切换':'需复查',report.home?.buttons,report.errors.length,report.externals.length,report.errors[0]?.slice(0,92)??'',report.check??'');
}
try{
  for(let i=0;i<ids.length;i+=quick?3:1)await Promise.all(ids.slice(i,i+(quick?3:1)).map(inspect));
} finally { await browser.close();await server?.close(); }
if(failures.length){console.error('需复核',...new Set(failures));process.exitCode=1;}
