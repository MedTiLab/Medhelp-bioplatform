// Disposable Chrome profile. After the initial page load every command and
// observation travels through the real stdio server, including file choosers.
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {mkdir,writeFile} from 'node:fs/promises';
import sharp from 'sharp';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {mcpConfig} from '../app/mcp/config.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {runPi} from '../app/pi/agent.mjs';
import {publicMenu} from '../app/pi/transport.mjs';

const fixture=await startPiFixture();
const checkScope=process.env.BP_PI_SCOPE==='1';
const coverage=[];

// Replay the exact browser request with the external provider privacy policy.
// This call never leaves this process. The model fixture only chooses a read.
async function unsharedCatalog(body){
  const previous=globalThis.fetch;
  let payload;
  globalThis.fetch=async(url,init)=>{
    if(String(url)!=='https://audit.invalid/v1/chat/completions')return previous(url,init);
    payload=JSON.parse(init.body);
    const chunk=(delta,finish_reason=null)=>'data: '+JSON.stringify({
      id:'audit',choices:[{index:0,delta,finish_reason}]
    })+'\n\n';
    return new Response(chunk({role:'assistant',tool_calls:[
      {type:'function',index:0,id:'audit-read',function:{name:'read_page',arguments:'{}'}}
    ]})+chunk({},'tool_calls')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  };
  try{
    const {operations,planner,history,sharePage,settings,...current}=body;
    assert.equal((await runPi({...current,planner,registered:operations?.map(m=>m.name),settings:{
      ...settings,provider:'custom',baseUrl:'https://audit.invalid/v1',key:'audit-placeholder'
    }},AbortSignal.timeout(6000))).kind,'read');
    const content=payload.messages.at(-1).content;
    const sent=JSON.parse(Array.isArray(content)?content[0].text:content);
    assert.deepEqual(Object.keys(sent).sort(),['actions','state','text','tool']);
    for(const action of sent.actions)assert.deepEqual(Object.keys(action).sort(),['id','label']);
    const aliases=new Map();
    publicMenu(body.tool,body.actions,aliases);
    return {
      methods:payload.tools.map(t=>t.function.name),
      actions:sent.actions.map(a=>aliases.get(a.id)??a.id),
    };
  }finally{globalThis.fetch=previous;}
}

async function invoke(name,args){
  const {operations,revision}=await call('list_operations',{tab});
  assert.ok(operations.some(o=>o.name===name),name+' not in '+operations.map(o=>o.name));
  return call('call_operation',{tab,name,revision,args,picture:false});
}
async function assertPiScope(page,tool){
  const ask=page.locator('.ask:visible'),box=ask.locator('textarea');
  const {operations}=await call('list_operations',{tab});
  const prefix=({sigcurve:'stats',flowcyto:'flow',figsmith:'figure',pixelogy:'image',biosketcher:'sketch'})[tool]??tool;
  assert.ok(operations.every(m=>m.name.startsWith(prefix+'_')),tool+' methods');
  await ask.locator('.say[aria-busy=false]').waitFor({state:'attached',timeout:8000});
  const mark='核对本页结果 '+tool;
  const before=fixture.requests.length;
  await box.fill(mark);
  const [response]=await Promise.all([page.waitForResponse(fixture.origin+'/__bp/pi'),box.press('Enter')]);
  await ask.locator('.chat-reply').first().waitFor({timeout:12000});
  assert.equal(fixture.requests.length,before+1,await ask.locator('.chat-reply').last().innerText());
  const {history,actions,tool:id,page:sent}=fixture.requests.at(-1);
  assert.equal(id,tool);
  assert.ok(!history?.length,'另一页的对话进入了新页面');
  assert.equal(sent.subject,(await read()).subject);
  assert.ok(actions.every(a=>!/^(open:|panel:|host:home)/.test(a.id)));
  const names=fixture.payloads.at(-1).tools.map(t=>t.function.name);
  const common=['read_page','list_actions','list_examples','request_action','clarify','page_content','page_picture','page_operate'];
  assert.ok(names.every(name=>common.includes(name)||name.startsWith(prefix+'_')),names.join());
  for(const op of operations)assert.ok(names.includes(op.name),op.name);
  const external=await unsharedCatalog(response.request().postDataJSON());
  const available=operations.map(op=>op.name);
  const privateMethods=available.filter(name=>external.methods.includes(name));
  const missing=available.filter(name=>!privateMethods.includes(name));
  assert.deepEqual(missing,[],id+' 有网页已注册但助手不可用的方法');
  const gaps=actions.filter(action=>!external.actions.includes(action.id)).map(action=>action.id);
  coverage.push({tool:id,nativeMethods:available,privateMethods,missing,actions:actions.length,
    privateActions:external.actions.length,unlistedActions:gaps});
  assert.deepEqual(gaps,[],id+' 有网页命令未说明可用范围');
  console.log('  Pi',id,'参数方法',privateMethods.length+'/'+available.length,
    '菜单操作',external.actions.length+'/'+actions.length);
}
const client=new Client({name:'mcp-all',version:'1'});
const errors=[], failed=[];
let browser,tab;
let checkingPrivacy=false;
const debug=process.env.MCP_DEBUG?console.log:()=>{};

function largestCanvas(text){
  const views=[...text.matchAll(/\[(e\d+)\] 画布 (\d+)×(\d+)，左上角 (-?\d+),(-?\d+)/g)]
    .map(([,ref,w,h,x,y])=>({ref,w:+w,h:+h,x:+x,y:+y})).sort((a,b)=>b.w*b.h-a.w*a.h);
  assert.ok(views.length,'没有找到画布');
  return views[0];
}
async function verifyCanvas(bytes,text){
  const {w,h,x,y}=largestCanvas(text);
  const {data,info}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
  // Measure the middle, away from toolbar icons and labels on the edges.
  let lo=255,hi=0;
  for(let row=Math.max(0,Math.ceil(y+.2*h));row<Math.min(info.height,y+.8*h);row++){
    for(let col=Math.max(0,Math.ceil(x+.2*w));col<Math.min(info.width,x+.8*w);col++){
      const i=(row*info.width+col)*info.channels;
      const v=(data[i]+data[i+1]+data[i+2])/3;
      lo=Math.min(lo,v);
      hi=Math.max(hi,v);
    }
  }
  assert.ok(hi-lo>50,'中间画布没有绘制内容');
}
async function call(name,args={}){
  const result=await client.callTool({name,arguments:args});
  const out=JSON.parse(result.content[0].text);
  if(result.isError||out.error)throw Error(name+' '+(args.action??'')+' '+out.error);
  if(name==='see_page'){
    const image=result.content.find(c=>c.type==='image');
    assert.ok(image?.data?.length>1000,'没有收到页面截图');
    const bytes=Buffer.from(image.data,'base64');
    const {width,height}=await sharp(bytes).metadata();
    assert.equal(width,out.width);
    assert.equal(height,out.height);
    assert.ok(width>100&&height>100);
    const {channels}=await sharp(bytes).stats();
    assert.ok(channels.slice(0,3).some(c=>c.stdev>1&&c.max-c.min>32),'空白截图');
    if(!checkingPrivacy&&['molstar','pixelogy','flowcyto'].includes(out.tool))await verifyCanvas(bytes,await content('画布'));
    if(checkingPrivacy){
      // The synthetic secret controls are bright magenta on a white panel.
      // Neither their text nor their coloured backgrounds should be painted.
      const pixels=await sharp(bytes).removeAlpha().raw().toBuffer();
      for(let i=0;i<pixels.length;i+=3){
        if(pixels[i]>230&&pixels[i+1]<25&&pixels[i+2]>230)assert.fail('截图仍然显示敏感字段');
      }
    }else if(process.env.MCP_PICTURES){
      await mkdir(process.env.MCP_PICTURES,{recursive:true});
      await writeFile(process.env.MCP_PICTURES+'/'+out.tool+'.'+image.mimeType.slice(6),bytes);
    }
  }
  return out;
}
const read=async()=> (await call('read_page',{tab})).page;
const content=async(search)=> (await call('read_content',{tab,search})).text;
const operate=(...steps)=>call('operate',{tab,steps,accept:true,picture:false});
async function wait(contains){
  const out=await call('wait_for_page',{tab,contains,timeoutSeconds:15});
  assert.ok(out.ready,'没有等到 '+(contains??'页面就绪'));
  return out.page;
}
async function run(id){
  const action='tool:'+id;
  for(let i=0;i<40;i++){
    const {actions}=await call('list_actions',{tab,query:action});
    if(actions.some(a=>a.id===action)){
      const out=await call('run_action',{tab,action,accept:true,picture:false});
      debug(id,out.message?.slice(0,120),out.needsFile);
      return out;
    }
    await sleep(180);
  }
  throw Error('未找到操作 '+action);
}
async function file(action,name,text){
  const open=await run(action);
  assert.ok(open.needsFile,'没有收到文件选择请求 '+action);
  await call('give_files',{tab,files:[{name,text}],accept:true,picture:false});
}
const note=(page,text)=>page.facts.find(f=>f.text===text)?.note;
const tasks={
  async flowcyto(){
    await wait('Healthy Donor 1');
    await run('demo:cycle');
    const before=(await wait('CellCycle PI CFSE')).details;
    const text=await content();
    const ref=text.match(/\[(e\d+)\] 按钮 “[^”]*(?:矩形|Rectangle)/i)?.[1];
    assert.ok(ref,'没有找到矩形门工具');
    await operate({do:'click',ref});
    const plot=largestCanvas(await content('画布'));
    const point=(x,y)=>({x:plot.x+plot.w*x,y:plot.y+plot.h*y});
    await operate({do:'drag',...point(.15,.19),to:[point(.68,.78)]});
    const after=(await wait()).details;
    assert.equal(after.gates.length,before.gates.length+1);
    const gate=after.gates.find(g=>!before.gates.some(old=>old.id===g.id));
    assert.equal(gate.type,'rectangle');
    assert.ok(gate.count>0 && gate.count<after.rootCount);
    console.log('  操作画布拖出矩形门',after.rootCount,'→',gate.count);
  },
  async sigcurve(){
    await run('fixture-dose-response-4pl');
    await wait('已收敛');
    await run('descriptive');
    assert.match((await wait('已完成')).subject,/Kinase Inhibitor IC50/);
  },
  async pixelogy(){
    await run('Real sample|蛋白凝胶梯度稀释（NIH）');
    await wait('参照泳道');
    await run('quantify');
    await run('reference-2');
    assert.equal(note(await wait('第 2 条'),'参照泳道'),'第 2 条');
  },
  async figsmith(){
    await file('table-bar_sd','Pi-values.csv','Condition,Value\nControl,1\nControl,2\nControl,3\nSeries B,5\nSeries B,6\nSeries B,7\n');
    await wait('Pi-values');
    await run('preset-science-2col');
    assert.ok((await wait('science-2col')).facts.some(f=>f.text.startsWith('121 × ')));
  },
  async bondsmith(){
    await wait('C9H8O4');
    await run('study.new_compound');
    await file('structure.import','Ethanol.mol',[
      'Ethanol','  BioPlatform          2D','',
      '  3  2  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.5980    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0','  2  3  1  0  0  0  0','M  END',''
    ].join('\n'));
    await wait('C2H6O');
    assert.match((await run('structure.properties')).message,/C2H6O/);
    assert.ok(Math.abs(+note(await read(),'精确质量')-46.041865)<1e-5);
    assert.match((await invoke('bondsmith_check',{fields:['formula','mass']})).message,/C2H6O/);
  },
  async scidigitizer(){
    await run('workbench-demo');
    await run('trace-color-1');
    await run('resample-200');
    assert.equal(note(await wait('200'),'数据点'),'200');
    await invoke('scidigitizer_resample',{count:137});
    assert.equal(note(await wait('137'),'数据点'),'137');
  },
  async cytocount(){
    await run('#loadDefaultDemoBtn');
    await run('dilution-5');
    assert.match(note(await wait(),'稀释倍数和计数室深度'),/^5×/);
    await invoke('cytocount_dilution',{factor:7.5});
    assert.match(note(await wait(),'稀释倍数和计数室深度'),/^7\.5×/);
  },
  async molstar(){
    await file('open','Synthetic-water.pdb',[
      'HEADER    SYNTHETIC WATER',
      'HETATM    1  H1  HOH A   1      10.960  10.000  10.000  1.00 20.00           H',
      'HETATM    2  O   HOH A   1      10.000  10.000  10.000  1.00 20.00           O',
      'HETATM    3  H2  HOH A   1       9.760  10.930  10.000  1.00 20.00           H',
      'CONECT    2    1    3','END','',
    ].join('\n'));
    await run('apply-file');
    await run('atomic-detail');
    await run('reset');
    await operate({do:'wait',seconds:1});
    await run('select-2');
    await run('measure-distance');
    assert.match((await wait()).summary.join(' '),/Distance 0\.96/);
    const unit=(await read()).details.units[0].id;
    assert.match((await invoke('molstar_atoms',{positions:[1,2,3],unit,measure:true})).message,/Angle.*104/);
  },
  async gelfigure(){
    await run('btnDemo');
    await run('laneNumbers-on');
    assert.equal(note(await wait(),'泳道编号'),'显示');
    const dpi=(await read()).details.settings.dpiTop.find(o=>!o.selected).value;
    await invoke('gelfigure_setting',{field:'dpiTop',value:dpi});
    assert.equal((await wait()).details.settings.dpiTop.find(o=>o.selected).value,dpi);
  },
  async blotfigure(){
    await run('btnDemo');
    await run('tourOk');
    await run('galleryDone');
    await run('next2');
    await run('next2');
    assert.ok((await wait()).facts.some(f=>f.text==='出图 5 行'));
    const dpi=(await read()).details.settings.dpiTop.find(o=>!o.selected).value;
    await invoke('blotfigure_setting',{field:'dpiTop',value:dpi});
    assert.equal((await wait()).details.settings.dpiTop.find(o=>o.selected).value,dpi);
  },
  async cytoscape(){
    await run('onboarding-welcome-skip');
    await file('import-network','Hub-test.sif','Alpha edge Beta\nBeta edge Gamma\nBeta edge Delta\nDelta edge Eve\n');
    await wait('Hub-test.sif');
    await run('degree-hubs');
    assert.match((await wait()).summary.join(' '),/最大总度数.*为 3.*Beta.*已选 1 个节点/);
    const ids=(await read()).details.nodes.slice(0,2).map(n=>n.id);
    await invoke('cytoscape_select',{ids});
    assert.deepEqual(new Set((await wait()).details.selected),new Set(ids));
  },
  async biosketcher(){
    await run('csv');
    await file('load-csv','plate.csv','well,value\nA1,2.25\nA2,4.5\nH12,9.75\n');
    await wait('plate.csv');
    await run('build-csv');
    assert.ok(+note(await wait('Well plate heatmap'),'图层')>96);
  },
  async pstash(){
    await run('quick-start');
    await file('import','Dummy_007.fasta','>Dummy_007\n'+'ACGT'.repeat(30)+'\n');
    await wait('Dummy_007');
    await run('composition');
    assert.equal(note(await wait(),'GC 含量'),'50.00%');
    assert.match((await invoke('pstash_summary',{})).message,/Dummy_007/);
    await invoke('pstash_view',{view:'map',publication:true});
    assert.equal((await wait()).details.publication,true);
  }
};

// In a separate test profile only, add fake fields to the initial DOM. No
// credentials are used. The getters and event counters detect attempted access
// even if a later stage redacts the text sent back over MCP.
function mountPrivacyFixture(){
  const panel=document.createElement('div');
  panel.setAttribute('role','dialog');
  panel.style.cssText='position:fixed;top:10px;left:10px;z-index:2147483647;background:white;color:black;padding:10px';
  panel.innerHTML='<input type="password"><input name="apiKey"><textarea aria-label="API key">PROBE_FIELD_CONTENT</textarea>'+
    '<div contenteditable="true" aria-label="密钥">PROBE_FIELD_CONTENT</div>'+
    '<input type="number" aria-label="access token"><output>PROBE_UNTOUCHED</output>';
  const box=document.createElement('div');
  const nested=document.createElement('input');
  nested.autocomplete='current-password';
  box.attachShadow({mode:'open'}).append(nested);
  panel.append(box);
  const drag=document.createElement('button');
  drag.textContent='PROBE_DRAG';
  drag.onpointerdown=e=>{
    drag.setPointerCapture(e.pointerId);
    drag.textContent='PROBE_DRAG_STARTED';
  };
  drag.onpointercancel=e=>{if(!drag.hasPointerCapture(e.pointerId))drag.textContent='PROBE_DRAG_RELEASED';};
  panel.append(drag);
  const touched=()=>{panel.querySelector('output').textContent='PROBE_ACCESSED';};
  for(const f of [...panel.querySelectorAll('input,textarea,div[contenteditable]'),nested]){
    f.style.cssText='display:block;width:230px;height:30px;background:#ff00ff!important';
    for(const name of ['input','change','keydown','click'])f.addEventListener(name,touched);
    if('value' in f)Object.defineProperty(f,'value',{get(){touched();return 'PROBE_FIELD_CONTENT';},set:touched});
  }
  document.body.append(panel);
  panel.querySelector('input').focus();
}
async function setup(privacy){
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1580,height:1000},serviceWorkers:'block'});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',async dialog=>{errors.push('出现人工确认框');await dialog.dismiss();});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if (!url.protocol.startsWith('http') || url.origin===fixture.origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(settings=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(settings));
  },{...fixture.settings,...(checkScope?{}:{mode:'commands',model:''}),access:'direct',mcp:true,mcpAccess:'direct'});
  await page.goto(fixture.origin+(privacy?'/?tool=flowcyto':'/'));
  if(privacy)await page.frameLocator('iframe:not([inert])').locator('.sample.active').first().evaluate(mountPrivacyFixture);
  for(let i=0;i<80;i++){
    const home=(await call('list_pages').catch(()=>({pages:[]}))).pages.find(p=>p.tool===(privacy?'flowcyto':'home')&&p.id!==tab);
    if(home){assert.equal(home.access,'direct');tab=home.id;return page;}
    else await sleep(150);
  }
  assert.fail('没有连接到初始页面');
}
async function privacyTest(){
  checkingPrivacy=true;
  await setup(true);
  await wait('Healthy Donor 1');
  const text=await content();
  assert.ok(!text.includes('PROBE_FIELD_CONTENT')&&!JSON.stringify(await read()).includes('PROBE_FIELD_CONTENT'));
  assert.ok(text.includes('PROBE_UNTOUCHED'));
  const refs=[...text.matchAll(/\[(e\d+)\] 密码或密钥（不读取）/g)].map(m=>m[1]);
  assert.equal(refs.length,6);
  await call('see_page',{tab});
  await assert.rejects(operate({do:'press',key:'a'}),/密码和密钥/);
  for(const ref of refs){
    const result=await call('read_content',{tab,within:ref});
    assert.ok(!result.text.includes('PROBE_FIELD_CONTENT'));
    await assert.rejects(operate({do:'type',ref,text:'test'}),/密码和密钥/);
  }
  await assert.rejects(operate({do:'click',x:32,y:30}),/密码和密钥/);
  await assert.rejects(operate({do:'wait',text:'PROBE_FIELD_CONTENT',seconds:0}),/没有等到/);
  assert.ok((await content()).includes('PROBE_UNTOUCHED'));
  console.log('✓ 敏感字段、截图、按键、坐标点击与直接输入保护');
  const ref=text.match(/\[(e\d+)\] 按钮 “PROBE_DRAG”/)?.[1];
  assert.ok(ref);
  const drag={do:'drag',ref,to:Array.from({length:45},(_,i)=>({x:i%2?400:980,y:450}))};
  const ctrl=new AbortController();
  const pending=client.callTool({name:'operate',arguments:{tab,steps:[drag],picture:false}},undefined,{signal:ctrl.signal});
  async function marker(value){
    for(let i=0;i<60;i++){
      if((await content(value)).includes(value))return;
      await sleep(80);
    }
    assert.fail('未收到拖动事件 '+value);
  }
  try{await marker('PROBE_DRAG_STARTED');}
  finally{ctrl.abort();await assert.rejects(pending);}
  await marker('PROBE_DRAG_RELEASED');
  console.log('✓ stdio 取消拖动后页面收到 pointercancel 并释放指针');
}
try{
  const port=new URL(fixture.origin).port;
  assert.notEqual(port,'5281');
  await client.connect(new StdioClientTransport(mcpConfig(port).mcpServers.bioplatform));
  const {tools}=await client.listTools();
  for(const name of ['open_tool','see_page','read_content','run_action','give_files','operate'])assert.ok(tools.some(t=>t.name===name),name);
  browser=await chromium.launch({channel:'chrome'});
  const chosen=process.argv.length>2?process.argv.slice(2):[...Object.keys(tasks),'privacy'];
  const toolsToTest=chosen.filter(t=>t!=='privacy');
  const main=toolsToTest.length?await setup(false):null;
  for(const tool of toolsToTest){
    try{
      const opened=await call('open_tool',{tab,tool});
      assert.equal(opened.access,'direct');
      assert.equal(opened.tool,tool);
      tab=opened.tab;
      await wait();
      await tasks[tool]();
      if(checkScope)await assertPiScope(main,tool);
      const text=await content();
      assert.ok(text.length>80 && /\[e\d+\]/.test(text),'没有正文或控件');
      const image=await call('see_page',{tab});
      assert.equal(image.tool,tool);
      console.log('✓',tool,image.width+'×'+image.height,text.length+' 字符');
    }catch(e){
      failed.push(tool);
      console.error('✗',tool,e.message.slice(0,300));
      if(process.env.MCP_DEBUG)debug((await read().catch(()=>null))?.facts);
      const current=(await call('list_pages')).pages.at(-1);
      if(current)tab=current.id;
    }
  }
  await main?.close();
  if(chosen.includes('privacy'))await privacyTest();
  assert.deepEqual(errors,[]);
  if(checkScope)assert.deepEqual(fixture.requests.map(r=>r.tool),toolsToTest);
  else assert.deepEqual(fixture.requests,[]);
  assert.deepEqual(failed,[]);
}finally{
  if(checkScope){
    const dir='test-results/assistant-coverage';
    await mkdir(dir,{recursive:true});
    await writeFile(dir+'/report.json',JSON.stringify({pages:coverage,failed},null,2));
  }
  await browser?.close();
  await client.close();
  await fixture.close();
}
