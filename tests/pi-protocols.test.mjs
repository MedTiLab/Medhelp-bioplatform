import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync,statSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {configure} from '../app/pi/providers.mjs';
import {runPi} from '../app/pi/agent.mjs';
import {defaults,endpoint} from '../app/shared/pi.ts';

const page={subject:'Confidential 91',summary:['Beta 340'],facts:[],question:null,busy:false,canUndo:false};
const actions=[{id:'tool:descriptive',label:'私有文档',note:'Do not send this'}, {id:'tool:user-file-123',label:'Demo'}];
const block={id:'fc_1',call_id:'call_1',type:'function_call',name:'request_action',arguments:'{"id":"tool:descriptive"}',status:'completed'};
const usage={input_tokens:30,output_tokens:10,total_tokens:40};
const response={id:'resp_1',object:'response',model:'test',output:[block],status:'completed',usage};
const message={id:'msg_1',type:'message',role:'assistant',model:'test',content:[],usage:{input_tokens:30,output_tokens:0}};
function sse(api){
  const events=api==='openai-responses'?[
    {type:'response.created',response:{...response,output:[],status:'in_progress'}},
    {type:'response.output_item.added',output_index:0,item:{...block,arguments:''}},
    {type:'response.function_call_arguments.delta',item_id:block.id,output_index:0,delta:block.arguments},
    {type:'response.function_call_arguments.done',item_id:block.id,output_index:0,arguments:block.arguments},
    {type:'response.output_item.done',item:block,output_index:0},{type:'response.completed',response}
  ]:api==='anthropic-messages'?[
    {type:'message_start',message},
    {type:'content_block_start',index:0,content_block:{type:'tool_use',id:'toolu_1',name:block.name,input:{}}},
    {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:block.arguments}},
    {type:'content_block_stop',index:0},
    {type:'message_delta',delta:{stop_reason:'tool_use',stop_sequence:null},usage:{output_tokens:10}},
    {type:'message_stop'}
  ]:[
    {id:'chatcmpl-1',choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:block.call_id,type:'function',function:{name:block.name,arguments:block.arguments}}]},finish_reason:null}]},
    {id:'chatcmpl-1',choices:[{index:0,delta:{},finish_reason:'tool_calls'}]}
  ];
  return new Response(events.map(e=>(e.type?'event: '+e.type+'\n':'')+'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
}
test('默认 Pi，拒绝未加密的外部服务和带密钥的网址',()=>{
  assert.equal(defaults.mode,'pi');
  assert.throws(()=>endpoint('custom','http://host.test/v1','openai-completions'));
  assert.throws(()=>endpoint('custom','https://host.test/?k=a','openai-responses'));
  assert.throws(()=>endpoint('openai','https://evil.test','openai-responses'));
});
for(const api of ['openai-completions','openai-responses','anthropic-messages']){
  test(api+' 直接请求、密钥隔离、菜单过滤、流式工具调用',async t=>{
    const folder=mkdtempSync(join(tmpdir(),'bp-pi-'));
    const orig=process.env.BP_PI_HOME;
    process.env.BP_PI_HOME=folder;
    t.after(()=>{if(orig)process.env.BP_PI_HOME=orig;else delete process.env.BP_PI_HOME;rmSync(folder,{recursive:true});});
    const settings={provider:'custom',model:'test',api,access:'confirm',baseUrl:'https://model.invalid/v1'};
    const signal=AbortSignal.timeout(6000);
    const key='unit-test-only';
    assert.deepEqual(await configure({op:'save',settings:{...settings,key}},signal),{hasKey:true});
    assert.equal(statSync(join(folder,readdirSync(folder)[0])).mode&0o777,0o600);
    assert.deepEqual(await configure({op:'status',settings:{...settings,baseUrl:'https://other.invalid/v1'}},signal),{hasKey:false});
    const requests=[];
    t.mock.method(globalThis,'fetch',async(url,init)=>{
      requests.push({url,init});
      return url.endsWith('/models')?Response.json({data:[{id:'test-2'},{id:'test'},{id:'unsafe name'}]}):sse(api);
    });
    assert.deepEqual((await configure({op:'models',settings},signal)).models,['test-2','test']);
    const request={settings,tool:'sigcurve',page:{...page,content:'private-body',details:{table:'private-table'}},
      history:[{ask:'private-question',text:'private-result'}],actions,text:'请计算描述性统计',
      operations:['stats_analyze','mcp__0__ticket'].map(name=>({name,description:'private-operation',inputSchema:{type:'object',properties:{}}}))};
    const result=await runPi(request,signal);
    assert.equal(result.kind,'propose');
    assert.equal(result.id,'tool:descriptive');
    assert.equal(requests.length,2);
    const {url,init}=requests[1];
    assert.equal(url,settings.baseUrl+({'openai-completions':'/chat/completions','openai-responses':'/responses','anthropic-messages':'/messages'})[api]);
    assert.equal(init.redirect,'error');
    assert.equal(api==='anthropic-messages'?init.headers['x-api-key']:init.headers.authorization,api==='anthropic-messages'?key:'Bearer '+key);
    assert.match(init.body,/描述性统计/);
    assert.doesNotMatch(init.body,/Confidential|Beta 340|Do not send|私有文档|user-file-123|unit-test-only|private-|stats_analyze|mcp__0__ticket/);
    assert.equal((await runPi({...request,sharePage:true},signal)).kind,'propose');
    const optedIn=requests.at(-1).init.body;
    for (const item of ['private-body','private-table','private-question','private-result','stats_analyze'])
      assert.ok(optedIn.includes(item),item);
    assert.doesNotMatch(optedIn,/mcp__0__ticket|unit-test-only/);
    await configure({op:'clear',settings},signal);
    await assert.rejects(runPi({settings,tool:'sigcurve',page,actions,text:'读取页面'},signal),/密钥/);
  });
}
