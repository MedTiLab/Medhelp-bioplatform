import assert from 'node:assert/strict';
import {regressionPdf} from '../reference/scidigitizer/experiments/pdf-vector/fixture-pdf.mjs';

const note=(page,text)=>page.facts.find(f=>f.text===text)?.note;
const value=(f,selector)=>f.locator(selector).innerText();
const idle=async f=>{
  await f.locator('#busy').waitFor({state:'hidden'});
  // Wait for the tool bridge to publish its next snapshot after a native redraw.
  await f.locator('body').evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
};
function png({name,bytes}) {
  assert.match(name,/\.png$/i);
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.subarray(-8,-4).toString(),'IEND');
  assert.ok(bytes.length>10000);
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
}

export const cases={
  async cytocount({f,run,read,download}){
    await f.locator('#loadDefaultDemoBtn:enabled').waitFor();
    await run('#loadDefaultDemoBtn','打开明场计数示例');
    await f.locator('#exportMenuBtn:enabled').waitFor();
    const start=await read();
    const initialConcentration=await value(f,'#concValue');
    await run('dilution-5','稀释倍数设为 5 倍并重算浓度');
    assert.equal(await f.locator('#dilutionInput').inputValue(),'5');
    assert.notEqual(await value(f,'#concValue'),initialConcentration);
    await run('count-small_cells','按小细胞预设重新计数');
    await f.locator('#analyzingOverlay').waitFor({state:'hidden'});
    await f.locator('#exportMenuBtn:enabled').waitFor();
    const state=await read();
    assert.match(note(state,'检测直径设置'),/4–18 µm/);
    assert.match(note(state,'稀释倍数和计数室深度'),/^5×/);
    assert.notEqual(note(start,'死细胞'),note(state,'死细胞'));
    const summary=await download('[data-export=summary]','导出汇总 CSV');
    const [columns,values]=summary.bytes.toString().trim().split(/\r?\n/).map(line=>line.split(','));
    const row=Object.fromEntries(columns.map((column,i)=>[column,values[i]]));
    assert.equal(row.sample_name,state.subject);
    assert.equal(row.dilution_factor,'5');
    assert.equal(row.live_count,note(state,'活细胞'));
    assert.equal(row.dead_count,note(state,'死细胞'));
    assert.ok(+row.ci95_low_cells_per_ml < +row.concentration_cells_per_ml && +row.ci95_high_cells_per_ml > +row.concentration_cells_per_ml);
    const cells=await download('[data-export=detections]','导出细胞列表 CSV');
    const [header,...rows]=cells.bytes.toString().trim().split(/\r?\n/).map(line=>line.split(','));
    const included=rows.filter(cell=>cell[header.indexOf('is_included')]==='true');
    assert.equal(included.length,+row.total_count);
    assert.equal(included.filter(cell=>cell[header.indexOf('label')]==='live').length,+row.live_count);
    const size=png(await download('[data-export=png]','导出标注图 PNG'));
    assert.ok(size.every(n=>n>200));
  },

  async scidigitizer({page,f,run,read,download}){
    await f.locator('#workbench-demo:enabled').waitFor();
    await run('workbench-demo','试用示例图');
    await f.locator('main.app-shell:not([hidden])').waitFor();
    await f.locator('[data-color-suggestion]').first().waitFor({state:'attached'});
    await idle(f);
    const start=await read();
    assert.match(note(start,'追踪目标'),/候选曲线/);
    await run('trace-color-1','自动追踪第 1 条候选曲线');
    await f.locator('#export-overlay:enabled').waitFor({state:'attached'});
    await idle(f);
    const trace=await read();
    assert.equal(note(trace,'数据点'),'100');
    assert.match(note(trace,'追踪目标'),/RGB/);
    // Keep the curve in pixel space until the user supplies genuine axis calibration.
    assert.equal(await f.locator('#export-csv').isDisabled(),true);
    assert.match(note(trace,'标定'),/已知刻度/);
    await run('resample-200','将当前曲线重采样为 200 点');
    await f.locator('#metric-points').filter({hasText:'200'}).waitFor({state:'attached'});
    await idle(f);
    await run('save-series','保存当前曲线，准备下一条');
    await f.locator('#metric-series').filter({hasText:'1'}).waitFor({state:'attached'});
    await idle(f);
    assert.equal(note(await read(),'已存曲线'),'1');
    const {bytes}=await download('export-project','保存取数项目');
    const project=JSON.parse(bytes);
    assert.equal(project.source.name,start.subject);
    assert.equal(project.series.length,1);
    const points=project.series[0].path;
    assert.equal(points.length,200);
    assert.ok(points.some(p=>p.observed) && points.every(p=>Number.isFinite(p.x) && Number.isFinite(p.y)));
    assert.ok(Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y))>10);
    assert.deepEqual(png(await download('export-overlay','导出叠加图 PNG')),[project.source.width,project.source.height]);

    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),run('open-file','打开文件')]);
    await chooser.setFiles({name:'vector.pdf',mimeType:'application/pdf',buffer:Buffer.from(regressionPdf())});
    const pdf=f.frameLocator('#experimental-pdf-view');
    await pdf.locator('#status').filter({hasText:'第 1 页已加载'}).waitFor();
    await idle(f);
    await run('full-page','将整页作为新子图提取矢量数据');
    await pdf.locator('#select-recommended:enabled').waitFor();
    await idle(f);
    await run('select-recommended','选中推荐曲线');
    await pdf.locator('#csv:enabled').waitFor();
    await idle(f);
    const vector=await read();
    assert.match(vector.subject,/vector\.pdf/);
    assert.equal(note(vector,'CSV 坐标'),'页面坐标');
    assert.equal(await pdf.locator('#candidates input:checked').count(),4);
    const csv=(await download('csv','导出 CSV')).bytes.toString().split(/\r?\n/);
    assert.equal(csv[1].split(',').length,8);
    assert.match(csv[1],/^page_x_pt,page_y_down_pt/);
    // The first source path is a four-point polyline on a 320 pt tall page.
    assert.deepEqual(csv.slice(2,6).map(line=>line.split(',').slice(0,2).map(Number)),
      [[30,276],[160,242],[290,271],[405,252]]);
    const svg=(await download('svg','导出 SVG')).bytes.toString();
    assert.match(svg,/viewBox="0 0 440 320"/);
    assert.match(svg,/<path\b/);
  },

  async biosketcher({page,f,run,read,download}){
    await f.locator('#docTitle').waitFor();
    await run('csv','从 CSV 创建插图');
    const csv='well,value\nA1,2.25\nA2,4.5\nH12,9.75\n';
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),run('load-csv','选择本地 CSV 文件')]);
    await chooser.setFiles({name:'plate.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await f.locator('#dialog textarea.code:enabled').waitFor();
    assert.equal(await f.locator('#dialog textarea.code').inputValue(),csv);
    await idle(f);
    const source=await read();
    assert.equal(note(source,'CSV 来源'),'plate.csv');
    assert.equal(note(source,'插图类型'),'孔板热图');
    await run('build-csv','根据 CSV 生成孔板热图');
    await f.locator('#dialog').waitFor({state:'hidden'});
    await f.locator('#layerList li').first().waitFor({state:'attached'});
    await idle(f);
    const heatmap=await read();
    assert.equal(heatmap.subject,'Well plate heatmap');
    assert.ok(+note(heatmap,'图层')>96);
    await run('17','执行投稿检查');
    const status=await value(f,'#dialog strong[role=status]');
    await idle(f);
    assert.equal(note(await read(),'投稿检查'),status);
    await run('close-dialog','关闭当前弹窗');
    await idle(f);
    const project=JSON.parse((await download('2','保存项目')).bytes);
    assert.equal(project.canvas.objects.length,+note(heatmap,'图层'));
    const wells=project.canvas.objects.filter(o=>o.type==='ellipse');
    assert.equal(wells.length,96);
    assert.equal(wells.filter(o=>o.fill!=='#ffffff').length,3);
    assert.notEqual(wells[0].fill,wells[95].fill);
    const svg=(await download('export-svg','导出 SVG')).bytes.toString();
    assert.equal(svg.match(/<ellipse\b/g)?.length,96);
    for (const v of [2.25,4.5,9.75]) assert.ok(svg.includes('>'+v+'</tspan>'));
  },

  async gelfigure({f,run,read,download}){
    await f.locator('#btnDemo').waitFor();
    await run('btnDemo','打开凝胶图示例');
    await f.locator('#preview svg').first().waitFor();
    await idle(f);
    const before=await f.locator('body').evaluate(()=>window.App.hist.length);
    await run('btnRedetectCrop','框内重新识别泳道和 Marker');
    await idle(f);
    assert.ok(await f.locator('body').evaluate(()=>window.App.hist.length)>before);
    await run('lane-2','选中第 2 条泳道');
    await idle(f);
    await run('laneNumbers-on','显示泳道编号');
    await idle(f);
    const state=await read();
    assert.match(note(state,'当前泳道'),/^2 /);
    assert.equal(note(state,'泳道编号'),'显示');
    const report=JSON.parse((await download('btnLog','导出处理日志')).bytes);
    assert.equal(report.source.file,state.subject);
    assert.equal(report.lanes.length,11);
    assert.equal(report.markers.length,1);
    assert.equal(report.style.laneNumbers,true);
    assert.ok(state.facts.some(f=>f.text===report.lanes.length+' 个加样孔'));
    // The native dialog must still warn about clipped pixels before exporting.
    const saving=download('btnSVG','导出 SVG');
    await Promise.race([saving,f.locator('#pfGo').waitFor()]);
    assert.match(await value(f,'#preflightDlg'),/过曝/);
    await f.locator('#pfGo').click();
    const svg=(await saving).bytes.toString();
    assert.match(svg,/<image\b[^>]*data:image\//);
    const numbers=Array.from(svg.matchAll(/>(\d+)<\/text>/g),m=>+m[1]);
    assert.deepEqual(numbers.slice(0,report.lanes.length),report.lanes.map((_,i)=>i+1));
  },

  async blotfigure({f,run,read,download}){
    await f.locator('#btnDemo').waitFor();
    await run('btnDemo','打开印迹图示例');
    await f.locator('#galleryDone').waitFor();
    await f.locator('#tourOk').waitFor();
    await idle(f);
    await run('tourOk','结束界面导览');
    await f.locator('#tourOk').waitFor({state:'hidden'});
    await idle(f);
    await run('galleryDone','确认当前图片分组并识别膜条');
    await f.locator('#next2').waitFor();
    await idle(f);
    assert.equal(await f.locator('#pieceList .pc-blot').count(),2);
    await run('next2','这组膜条对了，看下一组');
    await f.locator('#next2').filter({hasText:'生成蛋白框'}).waitFor();
    await idle(f);
    await run('next2','膜条对了，下一步生成蛋白框');
    await f.locator('#secRows.open').waitFor();
    await f.locator('#preview svg').first().waitFor();
    await idle(f);
    const count=await f.locator('#rowList .row-item').count();
    assert.equal(count,5);
    assert.ok((await read()).facts.some(f=>f.text==='出图 '+count+' 行'));
    await run('btnQuantOpen','打开定量工作台');
    await f.locator('#qTableWrap tr.sel').waitFor();
    await idle(f);
    await run('quant-sum','定量方式改为各道总和');
    await f.locator('#qMethodBox .on input[value=sum]').waitFor({state:'attached'});
    await idle(f);
    await run('qPlotShow','预览定量图');
    await f.locator('#qChartBox svg').waitFor();
    await idle(f);
    const state=await read();
    assert.equal(note(state,'定量方式'),'各道总和');
    assert.equal(note(state,'样本类型'),'尚未确认独立性');
    const table=await download('qCsv','导出定量结果 CSV');
    const rows=table.bytes.toString().trim().split(/\r?\n/).filter(line=>line.includes('/lane sum (control ratio)'));
    assert.equal(rows.length,count);
    const ratios=rows.map(line=>line.split(',').slice(3).map(Number));
    for (const lanes of ratios) {
      assert.equal(lanes.length,9);
      assert.ok(Math.abs(lanes.reduce((a,b)=>a+b,0)-1)<1e-6);
    }
    assert.equal(note(state,'当前行逐道结果'),ratios[0].map(v=>v.toFixed(3)).join('、'));
    const svg=(await download('qPlotSVG','导出定量图 SVG')).bytes.toString();
    assert.match(svg,/Quantitative Western blot plots/);
    assert.ok(svg.includes('lane sum') && svg.includes('Lane 9'));
  },
};
