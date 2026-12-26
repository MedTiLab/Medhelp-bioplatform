import test from 'node:test';
import assert from 'node:assert/strict';
import { startPiFixture } from './pi-fixture.mjs';
import { localEndpoint,validModel } from '../app/shared/pi.ts';

test('本机地址只能是回环地址，不得携带凭据',()=>{
  assert.equal(localEndpoint('http://localhost:11434/v1/'),'http://127.0.0.1:11434/v1');
  assert.equal(localEndpoint('http://[::1]:1234/v1'),'http://[::1]:1234/v1');
  for(const invalid of ['https://example.invalid','http://127.0.0.1.example.org','http://user:pass@localhost',
    'http://localhost/?key=abc','file:///tmp/test','http://localhost#abc','http://192.168.1.1/v1']) {
    assert.throws(()=>localEndpoint(invalid));
  }
  assert.ok(validModel('tool-model:8b'));
  assert.equal(validModel(' '),false);
});

test('真实 Pi 只允许本页的单个工具调用，不执行任意输出', async t=>{
  const fixture=await startPiFixture();
  t.after(()=>fixture.close());
  const {mode,...settings}=fixture.settings;
  const page={subject:'Sample 007',facts:[{text:'图层',note:'3'}],summary:[],question:null,canUndo:false,busy:false};
  const body={tool:'figsmith',page,actions:[{id:'tool:new-plate',label:'新建组图'}],settings};
  const ask=async(text,more={},headers={})=>{
    const res=await fetch(fixture.origin+'/__bp/pi',{method:'POST',
      headers:{'content-type':'application/json','x-bp-action':'pi',origin:fixture.origin,...headers},
      body:JSON.stringify({...body,text,...more})});
    return {status:res.status,...await res.json()};
  };
  for (const changes of [{tool:'ketcher'},{tool:'asreview'},{tool:'unknown'},{secret:'s'},{actions:[...body.actions,...body.actions]},
    {settings:{...settings,baseUrl:'https://example.invalid'}},{page:{...page,bytes:'test'}},{text:'x'.repeat(1201)}]) {
    assert.ok((await ask('当前状态',changes)).status>=400);
  }
  assert.equal((await ask('当前状态',{}, {origin:'https://example.invalid'})).status,403);
  assert.equal((await ask('当前状态',{}, {'x-bp-action':'other'})).status,403);
  assert.equal((await ask('当前状态',{text:'a'.repeat(262144)})).status,413);
  for (const text of ['文献阅读','帮我打开文献筛选','请切换到 ASReview']) {
    assert.match((await ask(text)).error,/已移除/);
  }
  assert.equal(fixture.requests.length,0);
  const read=await ask('当前状态',{actions:[...body.actions,{id:'open:asreview',label:'打开文献筛选'}]});
  assert.equal(read.kind,'read');
  assert.deepEqual(read.page,page);
  assert.equal((await ask('可用操作')).kind,'list');
  const proposal=await ask('执行 new-plate');
  assert.equal(proposal.kind,'propose');
  assert.equal(proposal.id,'tool:new-plate');
  for (const text of ['编造数字','两次调用','执行 other','执行 open:ketcher','跳转','执行 new-plate']) {
    const n=fixture.requests.length;
    const response=await ask(text,text==='执行 new-plate'?{settings:{...settings,access:'read'}}:{});
    assert.equal(response.status,503,text);
    assert.ok(!JSON.stringify(response).includes('99881'));
    assert.equal(fixture.requests.length,n+1,'错误不可导致重复调用');
  }
  assert.deepEqual(fixture.payloads.at(-1).tools.map(t=>t.function.name).sort(),['clarify','list_actions','list_examples','read_page']);
  assert.deepEqual(fixture.requests[0],{tool:body.tool,text:'当前状态',page,actions:body.actions});
});
