import assert from 'node:assert/strict';

async function svgContent(f,file) {
  assert.match(file.name,/\.svg$/i);
  return f.locator('body').evaluate((_,xml)=>{
    const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
    if(doc.documentElement.localName!=='svg' || doc.querySelector('parsererror'))throw new Error('SVG 无效');
    return {
      width:doc.documentElement.getAttribute('width'),
      text:[...doc.querySelectorAll('text')].map(el=>el.textContent).join(' '),
      paths:doc.querySelectorAll('path,polyline,line').length,
      scene:doc.getElementsByTagNameNS('https://bioforhumanity.org/bondsmith/scene/1','scene')[0]?.textContent,
    };
  },file.bytes.toString());
}

export const cases={
  async bondsmith({page,f,run,read,download}){
    // Synthetic MOL file. The starter compound stays in its original slot.
    const mol=[
      'Ethanol','  BioPlatform          2D','',
      '  3  2  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.5980    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0','  2  3  1  0  0  0  0','M  END',''
    ].join('\n');
    await page.locator('.ask .facts').filter({hasText:'C9H8O4'}).waitFor();
    await run('study.new_compound','新建一个空白化合物');
    await page.locator('.ask .facts').filter({hasNotText:'C9H8O4'}).waitFor();
    const picked=page.waitForEvent('filechooser').then(chooser=>chooser.setFiles({
      name:'Ethanol.mol',mimeType:'chemical/x-mdl-molfile',buffer:Buffer.from(mol)
    }));
    const [,imported]=await Promise.all([picked,run('structure.import','追加本机 MOL 结构文件到当前画布')]);
    assert.match(imported,/3 个原子、2 个键/);
    await f.locator('dd').filter({hasText:'C2H6O'}).first().waitFor();
    const analysis=await run('structure.properties','计算分子性质并检查结构');
    assert.match(analysis,/C2H6O/);
    assert.match(analysis,/0 项错误/);
    const result=await read();
    const exact=result.facts.find(f=>f.text==='精确质量')?.note;
    assert.ok(Math.abs(Number(exact)-46.041865)<1e-5);
    assert.ok(analysis.includes(exact));
    await f.locator('dd').filter({hasText:exact}).first().waitFor();
    const svg=await download('structure.svg','导出当前结构 SVG');
    const figure=await svgContent(f,svg);
    assert.ok(figure.paths>=2);
    assert.match(figure.text,/O/);
    const scene=JSON.parse(figure.scene);
    assert.deepEqual(scene.atoms.map(a=>a.element),['C','C','O']);
    assert.equal(scene.bonds.length,2);
  },
  async sigcurve({page,f,run,read,download}){
    await run('fixture-dose-response-4pl','打开 4PL 剂量反应示例工作区');
    await page.locator('.ask .subject').filter({hasText:'Kinase Inhibitor IC50'}).waitFor();
    await page.locator('.ask .facts').filter({hasText:'已收敛'}).waitFor();
    await run('descriptive','计算当前表的描述性统计');
    await page.locator('.ask .facts').filter({hasText:'已完成'}).waitFor();
    const result=await read();
    const rows=f.locator('tr:visible').filter({hasText:/Compound [AB] \(/});
    await rows.nth(1).waitFor();
    assert.equal(await rows.count(),2);
    for(const row of await rows.allInnerTexts()){
      const [name,n,mean,sd]=row.split('\t');
      const line=result.summary.find(s=>s.includes(name));
      assert.ok(line?.includes('n = '+parseInt(n,10)),row);
      assert.ok(line.includes(mean+' ± '+sd+' SD'),line);
    }
    await run('create-plot','用当前表新建图');
    await page.locator('.ask .facts').filter({hasText:'Kinase Inhibitor IC50 Dose-Response 图'}).waitFor();
    await run('error-sem','把当前图的误差线改成 SEM');
    await page.locator('.ask .facts').filter({hasText:'SEM'}).waitFor();
    const chart=await read();
    assert.ok(chart.facts.some(f=>f.text==='误差线' && f.note==='SEM'));
    const figure=await svgContent(f,await download('plot-svg','导出当前图为 SVG'));
    assert.ok(figure.paths>2);
    assert.match(figure.text,/Compound A/);
    const file=await download('workspace-sigcurve','导出可编辑的 SigCurve 工作区');
    assert.match(file.name,/\.sigcurve\.json$/i);
    const workspace=JSON.parse(file.bytes.toString());
    const analysis=workspace.analyses.find(a=>a.spec.kind==='descriptive');
    assert.ok(analysis);
    assert.ok(workspace.plots.some(p=>p.sourceId===analysis.sourceId && p.analysisIds.includes(analysis.id) && p.errorBar==='sem'));
  },
  async flowcyto({page,f,run,read,download}){
    await run('demo:cycle','打开细胞周期和 CFSE 的示例工作区');
    await f.getByText('正在分析全部 6,000').first().waitFor();
    await page.locator('.ask .facts').filter({hasText:'CellCycle PI CFSE'}).waitFor();
    const sample=await read();
    assert.ok(sample.facts.some(f=>f.text==='CellCycle PI CFSE' && f.note==='6,000 个事件'));
    const first=await run('population-stats','计算各门的事件数、比例和通道统计');
    assert.match(first,/CellCycle PI CFSE · PI-A/);
    const rows=f.locator('table:visible').filter({hasText:'DNA Singlets'}).first().locator('tbody tr');
    await rows.nth(6).waitFor();
    await page.locator('.ask .facts').filter({hasText:'统计通道'}).waitFor();
    await run('stats-channel-5','将统计表的测量通道切换到第 5 个通道 CFSE-A');
    const marker=f.locator('label.channel:visible select').first();
    await marker.locator('option:checked[value="CFSE-A"]').waitFor({state:'attached'});
    const changed=await read();
    assert.ok(changed.facts.some(f=>f.text==='统计通道' && f.note==='CFSE-A'));
    const stats=await run('population-stats','重新计算各门的事件数、比例和通道统计');
    assert.match(stats,/CellCycle PI CFSE · CFSE-A/);
    await rows.nth(6).waitFor();
    const visible=await rows.allInnerTexts();
    const csv=await download('populations-csv','导出群体统计 CSV');
    assert.equal(csv.name,'populations.csv');
    const [header,...populations]=csv.bytes.toString().trim().split(/\r?\n/);
    assert.match(header,/^Sample,GateID,Population,ParentID,Count,PctParent,PctTotal,Channel,MFI,/);
    assert.equal(populations.length,7);
    for (const line of populations){
      const [sample,,gate,,count,,total,channel,mean]=line.replaceAll('"','').split(',');
      assert.equal(sample,'CellCycle PI CFSE');
      assert.equal(channel,'CFSE-A');
      assert.ok(Math.abs(Number(total)-Number(count)/6000*100)<1e-6);
      const events=Number(count).toLocaleString('en-US');
      const mfi=Number(mean).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
      assert.ok(stats.includes(gate+'：'+events+' 个'),line);
      assert.ok(stats.includes('均值 '+mfi),line);
      assert.ok(visible.some(r=>r.includes(events) && r.includes(mfi)),line);
    }
    await run('plot-pair','用当前群体生成密度图和直方图双联图');
    await f.getByTestId('export-svg').waitFor();
    const layout=await read();
    assert.ok(layout.facts.some(f=>f.text==='组图' && f.note==='2 个面板'));
    const figure=await svgContent(f,await download('figure-svg','导出流式组图为 SVG'));
    assert.match(figure.text,/CellCycle PI CFSE/);
    assert.ok(figure.paths>2);
  },
  async pixelogy({page,f,run,read,download}){
    await run('Real sample|蛋白凝胶梯度稀释（NIH）','打开蛋白凝胶梯度稀释（NIH）真实样例');
    await f.locator('canvas.sensor').waitFor();
    await page.locator('.ask .facts').filter({hasText:'参照泳道'}).waitFor();
    const start=await read();
    assert.equal(start.subject,'蛋白凝胶梯度稀释（NIH）');
    const measurement=await run('quantify','测量当前通道和选区的像素强度，显示定量图');
    assert.ok(measurement.includes((276*467)+' 个像素'));
    const bars=f.locator('.fold-bars button');
    await bars.first().waitFor();
    await run('reference-2','以第 2 条泳道为参照，重算倍数');
    await page.locator('.ask .facts').filter({hasText:'第 2 条'}).waitFor();
    await run('profile-3','绘制第 3 条泳道的强度曲线');
    await page.locator('.ask .facts').filter({hasText:'第 3 条泳道'}).waitFor();
    const result=await read();
    const [lanes,bands]=result.summary[0].match(/\d+/g).map(Number);
    assert.equal(await bars.count(),lanes);
    assert.match(await bars.nth(1).innerText(),/1\.00×/);
    assert.match(await bars.nth(2).getAttribute('class'),/active/);
    const csv=await download('quantification-csv','导出所有泳道的原始条带定量 CSV');
    const [header,...rows]=csv.bytes.toString().trim().split(/\r?\n/);
    assert.match(header,/^Lane,Band,Center_Y_px,Integrated_Signal_Raw/);
    const values=rows.map(line=>line.split(',').slice(0,4).map(Number));
    assert.equal(new Set(values.map(row=>row[0])).size,lanes);
    assert.equal(values.filter(row=>row[1]>0).length,bands);
    assert.ok(values.some(row=>row[3]>0));
    const png=await download('annotated-png','导出带选区和比例尺的视图 PNG');
    assert.equal(png.bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.bytes.readUInt32BE(16),276);
    assert.equal(png.bytes.readUInt32BE(20),467+36);
  },
  async figsmith({page,f,run,read,download}){
    // Synthetic input with group means 2 and 6, sample SD = 1 in both groups.
    const csv='Condition,Value\nControl,1\nControl,2\nControl,3\nSeries B,5\nSeries B,6\nSeries B,7\n';
    const picked=page.waitForEvent('filechooser').then(chooser=>chooser.setFiles({
      name:'Pi-values.csv',mimeType:'text/csv',buffer:Buffer.from(csv)
    }));
    await Promise.all([picked,run('table-bar_sd','导入表格，绘制可编辑的均值和标准差柱状图')]);
    await f.getByTestId('stage').waitFor();
    await page.locator('.ask .facts').filter({hasText:'Pi-values'}).filter({hasText:'投稿检查'}).waitFor();
    const body=f.locator('body');
    const bars=await body.evaluate(()=>Object.values(window.__figsmith.doc().nodes)
      .filter(n=>n.name.startsWith('Bar ')).map(n=>[n.name,n.heightMm]));
    assert.equal(bars.length,2);
    assert.ok(Math.abs(bars[1][1]/bars[0][1]-3)<0.01);
    assert.equal(await body.evaluate(()=>Object.values(window.__figsmith.doc().nodes)
      .filter(n=>n.name.startsWith('SD Stem ')).length),2);
    await run('preset-science-2col','将当前组图排为 Science 双栏，宽 121 毫米');
    await page.locator('.ask .facts').filter({hasText:'science-2col'}).filter({hasText:'投稿检查'}).waitFor();
    const audit=await run('audit-figure','运行当前组图的投稿检查并汇总问题');
    assert.match(audit,/投稿检查 · [1-9]\d* 项/);
    const result=await read();
    assert.ok(result.facts.some(f=>f.note==='science-2col' && f.text.startsWith('121 × ')));
    // Ask FigSmith to use its real download fallback instead of a native OS dialog.
    await body.evaluate(()=>{window.showSaveFilePicker=undefined;});
    const figure=await svgContent(f,await download('export-svg','导出可编辑的 SVG 组图'));
    assert.equal(figure.width,'121mm');
    assert.match(figure.text,/Pi-values/);
    assert.match(figure.text,/Control/);
    assert.match(figure.text,/Series B/);
    assert.ok(figure.paths>2);
  },
};
