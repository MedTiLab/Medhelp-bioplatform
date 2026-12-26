import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeIntent} from '../app/frame/nativeIntent.ts';

test('原生复核直接调用独立服务，未连接时避免误改当前分析',()=>{
  const methods=['stats_native_run_descriptive','stats_native_run_hypothesis_test','image_native_list_fixtures'].map(name=>({name,readOnly:true}));
  assert.equal(nativeIntent('sigcurve','用原生 MCP 复核当前表的描述统计',methods).name,methods[0].name);
  assert.deepEqual(nativeIntent('sigcurve','复核 Welch t 检验',methods),{name:methods[1].name,args:{method:'welch_t'}});
  assert.equal(nativeIntent('pixelogy','列出原生 MCP 示例',methods).name,methods[2].name);
  assert.equal(nativeIntent('sigcurve','做 Welch t 检验',methods),undefined);
  assert.throws(()=>nativeIntent('sigcurve','复核 Welch t 检验',[]),/原生 MCP/);
});
