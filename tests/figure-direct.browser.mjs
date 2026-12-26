import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import {openWorkspace} from './background.mjs';
import {resolve} from 'node:path';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';
import {figureDrawing} from './figure-fixture.mjs';

const fixture=await startPiFixture();
let browser,client;
try {
  browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:[
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
  ]});
  const cdp=await browser.newBrowserCDPSession();
  const inspect=await openWorkspace(cdp,fixture.origin+'/?tool=figsmith',{...fixture.settings,access:'direct',mcpAccess:'direct',mcp:true});
  client=await connectMcp(fixture.origin);
  const {call}=client;
  let shared;
  for(let i=0;i<160&&!shared;i++){
    await pause(100);
    shared=(await call('list_pages')).pages?.find(p=>p.tool==='figsmith');
  }
  assert.equal(shared?.access,'direct',await inspect(()=>document.body.innerText.slice(0,250)));
  const tab=shared.id;
  const ask=async (name,args={})=>{
    const response=await call(name,{tab,...args});
    assert.ok(!response.error,name+' '+response.error);
    return response;
  };
  const list=await ask('list_operations');
  for (const name of ['figure_draw','figure_read','figure_icons','figure_plot_table','figure_export']) {
    const operation=list.operations.find(o=>o.name===name);
    assert.ok(operation?.inputSchema.properties,name);
    assert.equal(operation.readOnly,['figure_read','figure_icons'].includes(name));
  }
  async function exercise(state){
    const hidden=state==='background';
    assert.equal(await inspect(()=>document.hidden),hidden);
    const folder=resolve('test-results/figure-direct/'+state);
    await mkdir(folder,{recursive:true});
    for (const query of ['confocal microscope','significance bar chart']) {
      const icon=figureDrawing.add.find(p=>p.icon?.endsWith(query.replaceAll(' ','_'))).icon;
      const matches=await ask('find_icons',{query});
      assert.ok(matches.icons.some(i=>i.icon===icon),JSON.stringify(matches.icons));
    }
    const drawing=await ask('draw_figure',figureDrawing);
    assert.deepEqual(drawing.problems,[]);
    const reviewed=await ask('wait_for_page',{timeoutSeconds:15});
    assert.equal(reviewed.ready,true);
    assert.ok(reviewed.page.facts.some(f=>f.text==='投稿检查 100 分'&&f.note==='0 项错误，0 项警告'),reviewed.page.summary.join(' '));
    const read=await ask('read_figure',{picture:false});
    assert.equal(read.title,figureDrawing.new.title);
    assert.equal(read.objects.filter(i=>i.type==='connector').length,2);
    assert.equal(read.objects.filter(i=>i.type.startsWith('panel ')).length,2);
    for (const item of figureDrawing.add) {
      if(item.text)assert.ok(read.objects.some(o=>o.type==='text'&&o.text===item.text),item.text);
      if(item.icon)assert.ok(read.objects.some(o=>o.type==='icon'&&o.icon===item.icon),item.icon);
    }
    assert.deepEqual((await ask('read_page')).page.details.objects,read.objects);
    const files={};
    for (const format of ['png','svg']) {
      const output=await ask('export_figure',{format,folder});
      assert.ok(output.saved?.some(f=>f.endsWith('.'+format)),JSON.stringify(output.notes));
      const path=output.saved.find(f=>f.endsWith('.'+format));
      files[format]=await readFile(path);
      console.log(state,path);
    }
    assert.equal(files.png.subarray(1,4).toString(),'PNG');
    const svg=files.svg.toString();
    assert.match(svg,/<svg\b/);
    for(const {text} of figureDrawing.add)if(text)assert.ok(svg.includes('>'+text+'<'),text);
    assert.deepEqual(await inspect(()=>[document.hidden,document.querySelector('iframe:not([inert])').contentDocument.hidden,window.approvals]),[hidden,hidden,0]);
    return {files,read,drawing};
  }
  const first=await exercise('foreground');
  const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
  await cdp.send('Target.activateTarget',{targetId});
  const second=await exercise('background');
  assert.deepEqual(first.read.objects,second.read.objects);
  assert.ok(first.files.png.equals(second.files.png),'前后台 PNG 应一致');
  assert.ok(first.files.svg.equals(second.files.svg),'前后台 SVG 应一致');
  const keys=second.drawing.keys;
  const failed=await call('draw_figure',{tab,remove:[keys.a],add:[{type:'arrow',from:'missing',to:'missing'}]});
  assert.ok(failed.error);
  assert.deepEqual((await ask('read_figure',{picture:false})).objects,second.read.objects);
  const invalid=await call('draw_figure',{tab,new:{title:'Invalid'},add:[{type:'text'}]});
  assert.ok(invalid.error);
  assert.equal((await ask('read_figure',{picture:false})).documentId,second.read.documentId);
  const changed=await ask('draw_figure',{change:[{id:keys['a-left'],text:'Repeat',x:2,y:44}],remove:[keys.b]});
  assert.ok(changed.objects.some(o=>o.text==='Repeat'));
  const edited=await ask('read_figure',{picture:false});
  assert.ok(!edited.objects.some(o=>o.id===keys.b));
  assert.deepEqual(edited.objects.find(o=>o.id===keys['a-left']).box.slice(0,2),[8,50]);
  await ask('draw_figure',{new:{title:'Editable plot'}});
  const plot=await ask('plot_table',{name:'Values',chart:'bar',table:'Category,Value\nFirst,2\nSecond,4\nThird,7',x:10,y:10,w:72});
  assert.deepEqual(plot.columns,['Category','Value']);
  assert.ok(plot.objects.some(o=>o.type==='group'));
  assert.deepEqual(plot.objects[0].box.slice(0,3),[10,10,72]);
  assert.equal(await inspect(()=>window.approvals),0);
  assert.deepEqual(fixture.requests,[]);
  console.log('Chrome 组图前后台均通过 stdio 查图标、绘图、回读及导出，PNG 和 SVG 均逐字节一致。修改、失败回滚、删除和表格作图均通过。');
}finally{
  await client?.close();
  await browser?.close();
  await fixture.close();
}
