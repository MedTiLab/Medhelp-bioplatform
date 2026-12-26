import test from 'node:test';
import assert from 'node:assert/strict';
import {callNativeTool,listNativeTools,nativeServers} from '../app/mcp/native.mjs';

const table={columns:['Alpha','Beta'],rows:[[1,4],[2,5],[3,6]]};

test('upstream SigCurve stdio lists tools and computes statistics in an isolated table',async()=>{
  assert.ok(nativeServers().includes('sigcurve'));
  const catalog=await listNativeTools('sigcurve');
  assert.equal(catalog.scope,'isolated');
  assert.equal(catalog.version,'0.3.2');
  assert.equal(catalog.tools.length,37);
  const tool=name=>catalog.tools.find(t=>t.name===name);
  assert.equal(tool('create_table').callable,false);
  assert.equal(tool('run_descriptive').callable,true);
  assert.ok(tool('run_descriptive').inputSchema.properties.rows);
  assert.ok(tool('run_descriptive').nativeInputSchema.properties.sourceId);
  assert.equal(tool('export_file').callable,false);
  const result=await callNativeTool('sigcurve','run_descriptive',table);
  assert.deepEqual(result.steps,['create_table','run_descriptive']);
  assert.equal(result.scope,'isolated');
  assert.equal(result.data.methodSignature.algorithmId,'descriptive');
  assert.deepEqual(result.data.result.groups.map(g=>[g.groupName,g.n,g.mean,g.sd]),[['Alpha',3,2,1],['Beta',3,5,1]]);
  const second=await callNativeTool('sigcurve','run_hypothesis_test',{...table,method:'welch_t'});
  const {estimateA,estimateB,difference,df,pValue}=second.data.result;
  assert.deepEqual([estimateA,estimateB,difference,df],[2,5,-3,4]);
  assert.ok(Math.abs(pValue-0.0213116411287567)<1e-12);
  const other=await callNativeTool('sigcurve','check_assumptions',{
    columns:['One','Two'],rows:[[2,7],[3,8],[4,13],[8,11],[9,12]]
  });
  assert.deepEqual(other.data.result.perGroup.map(g=>g.groupName),['One','Two']);
});

test('upstream Pixelogy stdio returns the read-only catalog and identifies in-memory image bytes',async()=>{
  assert.ok(nativeServers().includes('pixelogy'));
  const {tools}=await listNativeTools('pixelogy');
  assert.equal(tools.length,45);
  assert.equal(tools.find(t=>t.name==='list_fixtures').annotations.readOnlyHint,true);
  const {data}=await callNativeTool('pixelogy','list_fixtures');
  assert.equal(data.fixtures.length,data.count);
  assert.ok(data.fixtures.some(f=>f.id==='confocal_4ch_3d_v1'));
  const png=await callNativeTool('pixelogy','sniff_format',{headerBase64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'});
  assert.deepEqual([png.data.format,png.data.recognized,png.data.byteLength],['png',true,33]);
});

test('native calls reject foreign servers, side effects, file paths, malformed input and cancellation',async()=>{
  for(const name of ['__proto__','../sigcurve','constructor'])await assert.rejects(listNativeTools(name),/没有/);
  for(const name of ['__proto__','create_table','import_file','export_file','notion_publish']){
    await assert.rejects(callNativeTool('sigcurve',name,{}),/未开放/);
  }
  await assert.rejects(callNativeTool('pixelogy','sniff_format',{filePath:'test.png'}),/参数/);
  await assert.rejects(callNativeTool('sigcurve','run_descriptive',{...table,workspaceRoot:'/'}),/参数/);
  await assert.rejects(callNativeTool('sigcurve','run_descriptive',{...table,rows:[[2]]}),/列数/);
  await assert.rejects(callNativeTool('sigcurve','run_hypothesis_test',{...table,method:'paired_t',rows:[[1,null],[2,5],[3,8]]}),/配对/);
  await assert.rejects(callNativeTool('sigcurve','run_descriptive',table,AbortSignal.abort()),{name:'AbortError'});
});
