import assert from 'node:assert/strict';
import sharp from 'sharp';

async function importFile(page,run,id,prompt,name,mimeType,content) {
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),run(id,prompt)]);
  await chooser.setFiles({name,mimeType,buffer:Buffer.from(content)});
}

async function verifyPng({name,bytes}) {
  assert.match(name,/\.png$/i);
  const bitmap=sharp(bytes);
  const meta=await bitmap.metadata();
  assert.equal(meta.format,'png');
  assert.ok(meta.width>100 && meta.height>100);
  const {channels}=await bitmap.flatten({background:'#ffffff'}).stats();
  assert.ok(channels.some(c=>c.stdev>1 && c.max-c.min>32),'空白图像 '+name);
}

export const cases={
  async molstar({page,f,run,read,download}) {
    await f.locator('.msp-viewport canvas').first().waitFor();
    await importFile(page,run,'open','帮我打开文件','Synthetic-water.pdb','chemical/x-pdb',[
      'HEADER    SYNTHETIC WATER',
      'HETATM    1  H1  HOH A   1      10.960  10.000  10.000  1.00 20.00           H',
      'HETATM    2  O   HOH A   1      10.000  10.000  10.000  1.00 20.00           O',
      'HETATM    3  H2  HOH A   1       9.760  10.930  10.000  1.00 20.00           H',
      'CONECT    2    1    3','END','',
    ].join('\n'));
    await f.getByText('Synthetic-water.pdb',{exact:true}).first().waitFor();
    await page.locator('.ask .say').filter({hasText:'待应用文件'}).waitFor();
    await run('apply-file','请应用所选结构文件');
    await page.locator('.ask .facts').getByText('3',{exact:true}).waitFor();
    const frame=page.frames().find(frame=>frame.url().includes('/molstar/'));
    await frame.waitForFunction(()=>window.bpViewer.plugin.canvas3d.camera.getSnapshot().target[2]>9);
    assert.deepEqual((await read()).facts.map(item=>item.note),['1','3']);
    await run('atomic-detail','应用原子细节预设');
    await run('select-2','选择同一单元的前 2 个原子');
    await page.locator('.ask .say').filter({hasText:'已选 2 个元素'}).waitFor();
    await run('measure-distance','测量所选两原子的距离');
    await run('select-3','选择同一单元的前 3 个原子');
    await page.locator('.ask .say').filter({hasText:'已选 3 个元素'}).waitFor();
    await run('measure-angle','测量所选三原子的夹角');
    await page.locator('.ask .say').filter({hasText:'夹角 1 项'}).waitFor();
    const summary=(await read()).summary.join(' ');
    assert.match(summary,/H1 → O → H2/);
    assert.match(summary,/Distance 0\.96/);
    assert.match(summary,/Angle 104\.4/);
    assert.deepEqual(await frame.evaluate(()=>{
      const {distances,angles}=window.bpViewer.plugin.managers.structure.measurement.state;
      return [distances.length,angles.length];
    }),[1,1]);
    await run('deselect','取消原子选择');
    await page.locator('.ask .say').filter({hasText:'已选 0 个元素'}).waitFor();
    await verifyPng(await download('png','导出 PNG'));
  },
  async cytoscape({page,f,run,read,download}) {
    await f.getByTestId('onboarding-welcome-skip').waitFor();
    await run('onboarding-welcome-skip','跳过导览');
    await f.getByTestId('onboarding-welcome-dialog').waitFor({state:'detached'});
    await importFile(page,run,'import-network','请导入本机网络文件','Hub-test.sif','text/plain',
      'Alpha edge Beta\nBeta edge Gamma\nBeta edge Delta\nDelta edge Eve\n');
    await page.locator('.ask .subject').filter({hasText:'Hub-test.sif'}).waitFor();
    await f.getByRole('dialog').waitFor({state:'hidden'});
    // The summary can arrive before the network's initial layout is committed.
    // A later position update correctly invalidates a pending confirmation.
    const network=page.frames().find(frame=>frame.url().includes('/cytoscape/'));
    await network.waitForFunction(async()=>{
      const cy=window.bpCy;
      if(!cy?.ready||cy.running||window.bpCyLayout?.id!==cy.active)return false;
      const positions=Object.values(cy.positions);
      if(positions.length!==5||new Set(positions.map(n=>n.x+','+n.y)).size!==5)return false;
      for(let i=0;i<4;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
      return window.bpCy?.positions===cy.positions&&!window.bpCy.running;
    });
    const loaded=await read();
    assert.deepEqual(loaded.view.dialogs,[]);
    assert.deepEqual(loaded.facts.map(v=>v.note),['5','4']);
    await run('degree-hubs','分析节点度数并选中度数最高的节点');
    await page.locator('.ask .say').filter({hasText:'已选 1 个节点'}).waitFor();
    assert.match((await read()).summary.join(' '),/最大总度数.*为 3.*Beta.*已选 1 个节点/);
    await run('expand-neighbors','扩展选择到一阶邻居');
    await page.locator('.ask .say').filter({hasText:'已选 4 个节点'}).waitFor();
    assert.match((await read()).summary.join(' '),/已选 4 个节点/);
    await run('clear-selection','取消节点选择');
    await page.locator('.ask .say').filter({hasText:'已选 0 个节点'}).waitFor();
    await run('layout-circle','将网络图改成圆形布局');
    const positions=await f.locator('body').evaluate(()=>Object.values(window.bpCy.positions).map(n=>[n.x,n.y]));
    assert.equal(positions.length,5);
    const mean=i=>positions.reduce((sum,p)=>sum+p[i],0)/positions.length;
    const radius=positions.map(([x,y])=>Math.hypot(x-mean(0),y-mean(1)));
    assert.ok(radius[0]>0 && Math.max(...radius)-Math.min(...radius)<1,JSON.stringify(positions));
    const state=await read();
    assert.equal(state.canUndo,true);
    assert.match(state.summary.join(' '),/已选 0 个节点/);
    const image=await download('export-png','请导出网络图 PNG');
    await verifyPng(image);
    assert.ok(image.bytes.includes('Created with Cytoscape Web'));
    const svg=await download('export-svg','请导出网络图 SVG');
    assert.match(svg.name,/\.svg$/i);
    assert.match(svg.bytes.toString(),/<svg\b[^>]*><metadata>Created with Cytoscape Web/);
    for(const name of ['Alpha','Beta','Gamma','Delta','Eve'])assert.ok(svg.bytes.includes(name),name);
  },
};
