// Opt-in, billable integration test. Use a clean browser and only built-in
// samples / synthetic inputs. Never enable page sharing or print credentials.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import sharp from 'sharp';
import {connectMcp} from './mcp-client.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const settings={mode:'pi',provider:'deepseek',api:'openai-completions',model:'deepseek-v4-flash',
  baseUrl:'https://api.deepseek.com/v1',access:'direct',mcp:true,mcpAccess:'direct'};
const root=process.env.BP_TEST_APP?'test-results/assistant-desktop':'test-results/assistant-live';
const note=(page,name)=>page.facts.find(f=>f.text===name)?.note;
const tasks={
  async sigcurve({act,talk,data,save}){
    await talk('为什么在展示小样本时，散点比只画柱子更直观？一句话。',/分布|离群|差异|个体|数据点/);
    await act('帮我新建一个独立的列数据表，表名 Sample scores。A 列依次是 2、4、6，B 列依次是 3、5、9。先只建表。');
    assert.equal((await data()).table.name,'Sample scores');
    await act('就用当前表新建散点均值图，带标准差，图的标题写 Baseline。');
    const before=(await data()).plot;
    assert.equal(before.title,'Baseline');
    await act('把刚才的图改成箱线图加散点，标题换成 Summary，纵轴标成 Score。');
    const plot=(await data()).plot;
    assert.equal(before.id,plot.id);
    assert.equal(plot.representation,'box_points');
    assert.equal(plot.yTitle,'Score');
    assert.equal(plot.title,'Summary');
    const svg=await save('svg','帮我把当前统计图导出成 SVG 文件。');
    assert.match(svg,/Summary/);assert.match(svg,/Score/);
  },
  async pixelogy({run,wait,act,talk,data,save}){
    await run('Real sample|蛋白凝胶梯度稀释（NIH）');
    await wait('参照泳道');
    await talk('图像分析里 ROI 是什么意思？用一句话解释，不要截图。',/区域|感兴趣|选区/);
    await act('在这张图从像素 (15,25) 到 (115,85) 拉一条测量线，命名为 Scan。');
    const {selectedRoi:r}=await data();
    assert.equal(r.kind,'Line');
    assert.deepEqual([r.x,r.y,r.width,r.height],[15,25,100,60]);
    await act('把第 1 个选区改名为 Profile，保持可见。');
    assert.equal((await data()).rois[0].name,'Profile');
    await save('png','保存带选区标注的 PNG 图片。');
    await act('请打开图像工具自己的隐私保护面板，只打开面板。');
    assert.equal((await data()).panel,'Privacy');
    await act('请打开图像工具的 AI 连接设置面板，只打开原面板。');
    assert.equal((await data()).panel,'AI Studio');
  },
  async flowcyto({run,wait,act,talk,data,save}){
    await wait('Healthy Donor 1');await run('demo:cycle');await wait('CellCycle PI CFSE');
    await talk('用一句话解释流式图里的等高线和散点图在显示上有什么区别。',/密度|分布/);
    await act('把主图切成等高线图，配色使用 viridis。');
    assert.equal((await data()).plot.type,'contour');
    await act('请在当前主图新增一个矩形门叫 RegionA，按显示坐标，X 从 0.15 到 0.68，Y 从 0.2 到 0.8。');
    const d=await data();
    const gate=d.gates.find(o=>o.name==='RegionA');
    assert.ok(gate.count>0&&gate.count<d.rootCount);
    await act('用当前群体生成双联图，一边主图，一边直方图。');
    assert.ok((await data()).layout);
    await save('svg','请将刚才的流式组图以 SVG 格式导出。');
  },
  async scidigitizer({run,f,read,act,talk,save}){
    await run('workbench-demo');
    await f.locator('[data-color-suggestion]').first().waitFor({state:'attached'});
    await talk('为什么提取曲线前需要标定坐标轴？用一句话说明。',/像素|坐标|刻度/);
    await act('用第一种候选颜色自动追踪一条曲线。');
    assert.equal(note(await read(),'数据点'),'100');
    await act('把这条曲线重新采样到 137 个点。');
    assert.equal(note(await read(),'数据点'),'137');
    await save('png','请保存叠加了追踪曲线的 PNG 图。');
  },
  async cytocount({run,act,talk,data,save}){
    await run('#loadDefaultDemoBtn');
    await talk('计数图上的网格是干什么用的？一句话，先别改。',/区域|格|计数/);
    await act('请把稀释倍数调成 7.5 倍并重新计算。');
    assert.equal(Number((await data()).dilution),7.5);
    const grid=async()=> (await data()).layers.find(o=>o.id==='layerGrid').visible;
    assert.equal(await grid(),true);
    await act('只隐藏网格图层，其他标注保留。');
    assert.equal(await grid(),false);
    await save('png','导出当前带标注的计数图为 PNG。');
  },
  async gelfigure({run,wait,f,act,talk,save}){
    await run('btnDemo');
    await f.locator('#preview svg').first().waitFor();
    await talk('请解释泳道编号在读图时有什么用？一句话。',/位置|对应|样本|泳道/);
    await act('请把第 3 条泳道选中。');
    assert.match(note(await wait(),'当前泳道'),/^3 /);
    await act('把图上的泳道序号显示出来。');
    assert.equal(note(await wait(),'泳道编号'),'显示');
    const svg=await save('svg','把这张凝胶图保存为 SVG 文件。');
    assert.match(svg,/data:image/);
    assert.ok([...svg.matchAll(/>(\d+)<\/text>/g)].length>=11);
  },
  async blotfigure({run,wait,f,act,talk,data,save}){
    await run('btnDemo');await run('tourOk');await run('galleryDone');await run('next2');
    await talk('为什么排版前要确认每一行的位置？一句话，先别动。',/对应|对齐|标注|错位/);
    await act('当前这组膜条确认无误，下一步生成蛋白框和预览图。');
    await f.locator('#preview svg').first().waitFor({timeout:5000});
    assert.ok((await wait()).facts.some(o=>o.text==='出图 5 行'));
    await act('把这张图的输出分辨率设到 1200 DPI。');
    assert.equal((await data()).settings.dpiTop.find(o=>o.selected).value,'1200');
    assert.match(await save('svg','请直接导出当前印迹图为 SVG。'),/data:image/);
  },
  async cytoscape({file,wait,run,f,act,talk,data,save}){
    await run('onboarding-welcome-skip');
    await file('import-network','Hub-test.sif','Alpha edge Beta\nBeta edge Gamma\nBeta edge Delta\nDelta edge Eve\n');
    await wait('Hub-test.sif');
    await talk('网络图里的一阶邻居是什么意思？用一句话。',/直接|一条边|相连/);
    await act('只选中名称为 Beta 和 Delta 的两个节点。');
    const d=await data();
    assert.deepEqual(d.nodes.filter(n=>d.selected.includes(n.id)).map(n=>n.name).sort(),['Beta','Delta']);
    await act('把这张网络图排成圆形，保留选区。');
    const positions=await f.locator('body').evaluate(()=>Object.values(window.bpCy.positions).map(n=>[n.x,n.y]));
    assert.equal(positions.length,5);
    const mean=i=>positions.reduce((sum,p)=>sum+p[i],0)/positions.length;
    const radius=positions.map(([x,y])=>Math.hypot(x-mean(0),y-mean(1)));
    assert.ok(radius[0]>0&&Math.max(...radius)-Math.min(...radius)<1);
    assert.deepEqual((await data()).selected,d.selected);
    const svg=await save('svg','导出一份当前网络图的 SVG 文件。');
    for(const n of d.nodes)assert.ok(svg.includes(n.name));
  },
  async pstash({file,wait,run,act,talk,data,save}){
    await run('quick-start');
    await file('import','Dummy_007.fasta','>Dummy_007\n'+'ACGT'.repeat(30)+'\n');
    await wait('Dummy_007');
    await talk('图谱视图和序列视图各适合看什么？用一句话比较。',/碱基|序列|字符/);
    await act('仅显示序列视图，关闭出版模式。');
    assert.equal((await data()).view,'sequence');
    await act('切换为图谱视图，同时打开出版模式。');
    const d=await data();
    assert.equal(d.view,'map');assert.equal(d.publication,true);
    await save('svg','请导出当前图谱的 SVG 文件。');
  },
  async bondsmith({wait,act,talk,data,save}){
    await wait('C9H8O4');
    await talk('请解释绘图工作区和谱图工作区有什么区别，一句话，别操作。',/结构|分子/);
    await act('切到谱图工作区。');
    assert.equal((await data()).mode,'spectra');
    await act('切回绘图工作区，保留当前结构。');
    assert.equal((await data()).mode,'draw');
    const before=await save('svg','请先导出当前结构的 SVG 图。','before');
    await act('把当前绘图画布上的结构整体水平翻转。');
    const check=await act('请用本机检查当前结构，读取分子式和精确质量。');
    assert.match(check,/C9H8O4/);
    const after=await save('svg','请导出当前结构的 SVG 图。');
    const scene=svg=>JSON.parse(svg.match(/<bondsmith:scene[^>]*>([\s\S]+?)<\/bondsmith:scene>/)[1]);
    const orig=scene(before),changed=scene(after);
    assert.ok(orig.atoms.length>1);
    assert.deepEqual(changed.bonds,orig.bonds);
    const sums=orig.atoms.map(a=>{
      const b=changed.atoms.find(v=>v.id===a.id);
      assert.equal(a.position.y,b.position.y);
      return a.position.x+b.position.x;
    });
    assert.ok(Math.max(...sums)-Math.min(...sums)<1e-6);
    assert.notDeepEqual(before.match(/<line [^>]+>/g),after.match(/<line [^>]+>/g));
  },
  async molstar({file,run,wait,act,talk,save}){
    await file('open','Synthetic-water.pdb',[
      'HEADER    SYNTHETIC WATER',
      'HETATM    1  H1  HOH A   1      10.960  10.000  10.000  1.00 20.00           H',
      'HETATM    2  O   HOH A   1      10.000  10.000  10.000  1.00 20.00           O',
      'HETATM    3  H2  HOH A   1       9.760  10.930  10.000  1.00 20.00           H',
      'CONECT    2    1    3','END','',
    ].join('\n'));
    await run('apply-file');await run('atomic-detail');await run('reset');
    await talk('测三个原子的夹角时，顶点是哪一个？一句话。',/中间|第二|第 2/);
    await act('请测量同一个单元内第 1 和第 2 个原子之间的距离并标在图上。');
    assert.match((await wait()).summary.join(' '),/Distance 0\.96/);
    await act('再按顺序测第 1、2、3 个原子的夹角，保留距离标注。');
    assert.match((await wait()).summary.join(' '),/Angle.*104/);
    await save('png','把当前三维视图导出成 PNG。');
  },

  async figsmith({talk,act,data,save,local}){
    await talk('普通直线和吸附到图形的连接线有什么区别？只讲实际区别，不改图，限两句话。',/跟随|随|跟着|绑定/);
    await talk('那拖动右边的方框，哪一种会跟着走？一句话。',/吸附|连接线/);
    await act('给我新建一张横向组图，画两个浅蓝色圆角矩形，框内分别写“接收”和“核对”，两框之间留宽一点，先不连线。');
    const boxes=(await data()).objects.filter(o=>o.type==='group');
    assert.equal(boxes.length,2);
    await act('在原图上从“接收”框向“核对”框拉一根吸附箭头，保留其他内容。');
    const line=state=>state.objects.find(o=>o.type==='connector');
    const one=line(await data());
    assert.equal(one.from,boxes.find(o=>o.text==='接收').id);
    assert.equal(one.to,boxes.find(o=>o.text==='核对').id);
    const before=await save('svg','导出当前组图为 SVG','before',false);
    await act('把“核对”方框整体向下移 15 毫米，保留原来的连接。');
    const moved=await data();
    assert.equal(line(moved).to,one.to);
    const box=moved.objects.find(o=>o.id===one.to);
    assert.ok(Math.abs(box.box[1]-boxes.find(o=>o.id===one.to).box[1]-15)<.2);
    const after=await save('svg','导出当前组图为 SVG','moved',false);
    assert.notEqual(before,after);
    assert.notDeepEqual(line(moved).box,one.box);
    await act('把这根连接线改成红色折线，标上“确认”。');
    assert.equal(line(await data()).route,'orthogonal');
    await act('保留当前图，把框里的“核对”两个字换成“提交”，文字改成蓝色。');
    await act('在当前组图下方加一个显微镜图标，宽 14 毫米，放在 x=10 y=60 毫米的位置。');
    const done=await data();
    assert.ok(done.objects.some(o=>o.icon));
    assert.equal(line(done).to,one.to);
    const svg=await save('svg','请把目前这幅作品保存成可编辑的 SVG 文件。');
    for(const name of ['接收','提交','确认'])assert.ok(svg.includes(name),name);
    assert.doesNotMatch(svg,/>核对</);
    await local('撤销');
    assert.equal((await data()).objects.filter(o=>o.icon).length,0);
  },
  async biosketcher({talk,act,data,save,local}){
    await talk('解释一下为什么示意图中用矢量图标比截图更方便，先别画。一句话。',/放大|缩放|清晰|编辑|分辨率/);
    await act('新建一张 1000×500 像素的示意图。左边放显微镜图标，id 用 scope，右边放电脑图标，id 用 computer。位置在 (200,200) 和 (760,200)，图标大小都是 110。暂不连线。');
    const layers=async()=> (await data()).layers;
    assert.equal((await layers()).filter(o=>o.icon).length,2);
    await act('在现有画板上从 scope 拉一根蓝色的箭头到 computer。只追加这根吸附线，保留两个图标。');
    const line=async()=> (await layers()).find(o=>o.type==='connector');
    const before=await line();
    assert.equal(before.from,'spec:scope');
    assert.equal(before.to,'spec:computer');
    await act('把 computer 这个图标往下移 90 像素，保留其他图层和连接关系。');
    const after=await line();
    assert.equal(after.to,before.to);
    assert.ok(Math.abs((await layers()).find(l=>l.id===after.to).y-290)<1);
    assert.notDeepEqual(before.points,after.points);
    await act('把现有的这根连接线改成红色，线宽 6 像素，箭头改为圆头。');
    const changed=await line();
    assert.equal(changed.head,'circle');
    assert.equal(changed.strokeWidth,6);
    await act('在现有图上追加文字“结果汇总”，中心坐标 (500,420)，字号 32 像素，不动其余图层。');
    await act('把“结果汇总”改成“整理完毕”，同时把文字变成蓝色。');
    assert.equal((await layers()).length,4);
    const svg=await save('svg','请把完整画板导出成 SVG 文件。');
    assert.match(svg,/整理完毕/);
    assert.doesNotMatch(svg,/结果汇总/);
    await local('撤销');
    assert.ok((await layers()).some(o=>o.text==='结果汇总'));
  },
};

async function check(tool){
  const dir=root+'/'+tool;
  await mkdir(dir,{recursive:true});
  const report={tool,model:settings.model,sharePage:false,turns:[],files:[],errors:[]};
  const page=await browser.newPage({locale:'zh-CN',viewport:{width:1520,height:960},serviceWorkers:'block'});
  page.setDefaultTimeout(62000);
  page.on('pageerror',e=>report.errors.push(e.message));
  const {origin}=fixture;
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(!url.protocol.startsWith('http')||url.origin===origin)return route.continue();
    // AI Studio checks the local CLI and MCP service as soon as it opens.
    // Block even these fixed probes. Treat any other request as a failure.
    const req=route.request();
    if(tool==='pixelogy'&&url.origin==='http://127.0.0.1:47851'&&!url.search&&
      !req.headers().authorization&&!req.headers().cookie&&(
        (url.pathname==='/api/ai-cli/status'&&req.method()==='GET'&&!req.postData())||
        (url.pathname==='/mcp'&&req.method()==='POST'&&req.postData()===JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'}))
      )){
      (report.blockedLocalProbes??=[]).push(url.pathname);
    }else report.errors.push(url.origin);
    return route.abort();
  });
  await page.addInitScript(s=>{if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify(s))},settings);
  const ask=page.locator('.ask:visible'),input=ask.locator('form textarea');
  const f=page.frameLocator('iframe:not([inert])');
  let tab;
  const call=(name,args)=>client.call(name,{tab,...args});
  const read=async()=> (await call('read_page')).page;
  const data=async()=> (await read()).details;
  const wait=async contains=>{
    const result=await call('wait_for_page',{contains,timeoutSeconds:15});
    assert.ok(result.ready,'没有等到 '+(contains||'页面就绪'));
    return result.page;
  };
  const run=async id=>{
    const action='tool:'+id;
    for(let n=0;n<45;n++){
      const {actions}=await call('list_actions',{query:action});
      if(actions?.some(a=>a.id===action)){
        const res=await call('run_action',{action,accept:true,picture:false});
        assert.ok(!res.error,res.error);
        return res;
      }
      await sleep(200);
    }
    throw Error('未找到 '+action);
  };
  async function file(id,name,text){
    assert.ok((await run(id)).needsFile);
    const result=await call('give_files',{files:[{name,text}],accept:true,picture:false});
    assert.ok(!result.error,result.error);
  }
  const responses=[];
  page.on('response',r=>{if(r.url()===origin+'/__bp/pi')responses.push(r)});
  async function idle(){
    await ask.locator('.say[aria-busy=false]').waitFor({state:'attached'});
    await ask.locator('.chat-stop').waitFor({state:'detached'});
  }
  async function send(text,question=false,live=true){
    await idle();
    const start=responses.length;
    const turns=ask.locator('.turn'),index=await turns.count();
    await input.fill(text);
    await input.press('Enter');
    await turns.nth(index).locator('.chat-reply').waitFor();
    // Wait for automatic continuations and the native editor to settle.
    for(let i=0;i<8;i++){
      const count=await turns.count();
      await sleep(250);
      await idle();
      if(count===await turns.count())break;
    }
    assert.equal((await turns.nth(index).locator('.mine').innerText()).trim(),text);
    const calls=[];
    for(const r of responses.slice(start)){
      const payload=r.request().postDataJSON();
      assert.equal(payload.sharePage,undefined);
      assert.equal(payload.settings.provider,settings.provider);
      const result=await r.json();
      calls.push({version:result.version,kind:result.kind,method:result.name??result.id,args:result.args,error:result.error});
    }
    const reply=await turns.nth(index).locator('.chat-reply').innerText();
    const receipt=await turns.nth(index).locator('.chat-receipt summary').allTextContents();
    report.turns.push({text,reply,receipt,calls});
    console.log(tool,index+1,calls.map(c=>c.method||c.kind),reply.replaceAll('\n',' ').slice(0,100));
    if(live)assert.ok(calls.length&&calls.every(c=>c.version&&c.version!=='local'),'没有真实模型回执 '+reply.slice(0,100));
    if(question){
      assert.equal(calls.at(-1)?.kind,'answer');
      assert.deepEqual(receipt,[]);
      assert.match(reply,question);
      await page.screenshot({path:dir+'/answer-'+index+'.png'});
    }else assert.match(receipt.join(),/已返回/,reply.slice(0,130));
    return reply;
  }
  const act=text=>send(text),local=text=>send(text,false,false),talk=(text,re)=>send(text,re);
  async function save(ext,text,stem='export',live=true){
    const waiting=page.waitForEvent('download',{timeout:60000}).catch(()=>null);
    // The export warning belongs to the original tool. Only the fixture
    // operator accepts it, only on the built-in non-research samples.
    const sending=send(text,false,live);
    if(['gelfigure','blotfigure'].includes(tool)){
      const proceed=f.locator('#pfGo');
      await Promise.race([proceed.waitFor(),sending]);
      if(await proceed.isVisible()){
        report.preflight=await f.locator('#preflightDlg').innerText();
        await proceed.click();
      }
    }
    await sending;
    const download=await waiting;
    assert.ok(download,'未下载 '+text);
    const path=dir+'/'+stem+'.'+ext;
    await download.saveAs(path);
    const bytes=await readFile(path);
    const item={path,bytes:bytes.length};
    assert.ok(bytes.length>150);
    if(ext==='svg'){
      item.elements=await page.evaluate(xml=>{
        const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
        if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror'))throw Error('无效 SVG');
        return doc.querySelectorAll('path,image,rect,text,circle,polyline,polygon,line,ellipse,use').length;
      },bytes.toString());
      assert.ok(item.elements);
    }else{
      const bitmap=sharp(bytes);
      const {width,height,format}=await bitmap.metadata();
      assert.equal(format,'png');
      assert.ok(width>80&&height>80);
      assert.ok((await bitmap.stats()).channels.slice(0,3).some(c=>c.stdev>2));
      Object.assign(item,{width,height});
    }
    report.files.push(item);
    return bytes.toString();
  }
  try{
    await page.goto(origin+'/?tool='+tool);
    for(let i=0;i<120;i++){
      tab=(await client.call('list_pages')).pages?.find(p=>p.tool===tool)?.id;
      if(tab)break;
      await sleep(150);
    }
    assert.ok(tab,'没有连接到 '+tool);
    await idle();
    await wait();
    await tasks[tool]({page,f,read,wait,run,file,data,talk,act,local,save});
    assert.ok(report.turns.filter(t=>t.calls.some(c=>c.method)).length>=2);
    assert.ok(report.files.length);
    assert.deepEqual(report.errors,[]);
    assert.equal(fixture.requests.length,0);
    report.passed=true;
    console.log('PASS',tool);
  }catch(error){
    report.failure=error.message.slice(0,350);
    process.exitCode=1;
    console.error('FAIL',tool,error.stack.slice(0,440));
  }finally{
    report.state=await read().catch(()=>null);
    await page.screenshot({path:dir+'/screen.png'}).catch(()=>{});
    await writeFile(dir+'/report.json',JSON.stringify(report,null,2));
    await page.close();
  }
}
const fixture=await startPiFixture();
const client=await connectMcp(fixture.origin);
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const tool of process.argv.length>2?process.argv.slice(2):Object.keys(tasks))await check(tool);
}finally{await client.close();await browser.close();await fixture.close()}
