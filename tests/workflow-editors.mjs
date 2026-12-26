import assert from 'node:assert/strict';
export const cases={
  async pstash({page,f,run,read,download}){
    await f.getByRole('button',{name:/Skip tour|跳过导览/}).waitFor();
    await run('quick-start','关闭入门导览');
    await f.locator('body').evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),run('import','导入本机 FASTA 文件')]);
    const name='Dummy_007',seq='ACGT'.repeat(30);
    await chooser.setFiles({name:name+'.fasta',mimeType:'text/plain',buffer:Buffer.from('>'+name+'\n'+seq+'\n')});
    await page.locator('.ask .subject').filter({hasText:name}).waitFor();
    await run('composition','统计碱基组成和 GC 含量');
    const status=await read();
    assert.ok(status.facts.some(t=>t.text==='GC 含量'&&t.note==='50.00%'));
    assert.ok(status.facts.some(t=>t.text==='碱基组成'&&t.note==='A 30 · C 30 · G 30 · T 30'));
    await run('publish-map','绘制带比例尺的出版图谱');
    assert.ok((await read()).facts.some(t=>t.text==='图谱'&&t.note.includes('出版模式')));
    const svg=await download('export-svg','导出当前图谱为 SVG');
    assert.match(svg.bytes.toString(),/<svg[\s\S]*50\.0% GC/);
    assert.ok(svg.bytes.toString().includes(name));
    const data=await download('export-fasta','导出当前文档为 FASTA');
    assert.equal(data.bytes.toString().split('\n').slice(1).join('').trim(),seq);
  }
};
