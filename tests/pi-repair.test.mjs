// Real Pi stream parsing and argument validation. The model endpoint is stubbed
// in memory so these tests neither contact a provider nor modify a workspace.
import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {mkdtempSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {z} from 'zod/v4';
import {runPi} from '../app/pi/agent.mjs';
import {drawing,search} from '../app/biosketcher/draw.ts';
import {diagramMethod} from '../app/shared/diagram.ts';

const prior=process.env.BP_PI_HOME;
const home=mkdtempSync(join(tmpdir(),'bp-pi-test-'));
process.env.BP_PI_HOME=home;
after(()=>{
  if(prior===undefined)delete process.env.BP_PI_HOME;
  else process.env.BP_PI_HOME=prior;
  rmdirSync(home);
});

const settings={provider:'local',model:'test',baseUrl:'http://127.0.0.1:1234/v1',access:'confirm'};
const page={subject:'Untitled',facts:[],summary:[],question:null,busy:false,canUndo:false};
const schema=value=>z.toJSONSchema(value,{target:'draft-7'});
const draw={name:'sketch_draw',description:'绘制示意图',inputSchema:schema(drawing)};
const reads=[{name:'sketch_read',description:'读图',readOnly:true,inputSchema:{type:'object',properties:{}}},
  {name:'sketch_icons',description:'查找图标',readOnly:true,inputSchema:schema(search)}];
const request={settings,tool:'biosketcher',page,text:'从零绘制示意图，标出 A 和 B',
  actions:[{id:'tool:example-cell',label:'细胞结构样例'}],operations:[draw,...reads]};
const objects=[{id:'a',x:90,y:110,text:'A'},{id:'b',x:260,y:110,text:'B'}];
const call=(name,args)=>({name,arguments:JSON.stringify(args)});
const valid=call('sketch_draw',{objects,continueTask:true});
const invalid=call('sketch_draw',{objects:[{text:'invalid-X',x:50}]});
const refused=call('request_action',{id:'tool:unknown'});

function simulate(t,...answers){
  const sent=[];
  t.mock.method(globalThis,'fetch',async (_url,init)=>{
    sent.push(JSON.parse(init.body));
    const answer=answers.shift();
    if(answer instanceof Response)return answer;
    const tool_calls=Array.isArray(answer)?answer.map((fn,index)=>({index,id:'call_'+index,type:'function',function:fn})):null;
    const event=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-test',choices:[{index:0,delta,finish_reason}]})+'\n\n';
    return new Response(event({role:'assistant',...(tool_calls?{tool_calls}:{content:answer})})+
      event({},tool_calls?'tool_calls':'stop')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  });
  return sent;
}
const run=(overrides={})=>runPi({...request,...overrides},AbortSignal.timeout(6000));
const system=payload=>payload.messages[0].content;

const coordinates=z.array(z.tuple([z.number(),z.number()]));
const vertices=[[0,0],[1,0],[1,1]];
for (const [tool,name,input,args] of [
  ['figsmith','figure_draw',z.object({add:z.array(z.object({points:coordinates}))}),{add:[{points:vertices}]}],
  ['flowcyto','flow_add_gate',z.object({vertices:coordinates}),{vertices}],
]) {
  test(name+' 发往 DeepSeek 的每个坐标限定为两个数字，模型回传的点保持原样',async t=>{
    const sent=simulate(t,[call(name,args)]);
    const output=await run({tool,actions:[],sharePage:true,
      settings:{...settings,provider:'deepseek',model:'deepseek-v4-flash',baseUrl:'https://api.deepseek.com/v1',key:'test-key-only'},
      operations:[{name,description:name,inputSchema:schema(input)}]});
    assert.equal(sent.length,1);
    const props=sent[0].tools.find(entry=>entry.function.name===name).function.parameters.properties;
    const points=tool==='figsmith'?props.add.items.properties.points:props.vertices;
    assert.deepEqual(points.items,{type:'array',items:{type:'number'},minItems:2,maxItems:2});
    assert.equal(output.name,name);
    assert.deepEqual(output.args,args);
  });
}

test('模型拒绝请求时只显示状态码和固定说明，隐藏服务原文',async t=>{
  const sent=simulate(t,new Response('private-provider-detail',{status:400}));
  await assert.rejects(run(),error=>{
    assert.match(error.message,/HTTP 400.*请求格式/);
    assert.doesNotMatch(error.message,/private-provider-detail/);
    return true;
  });
  assert.equal(sent.length,1);
});

for(const [type,answer,reason] of [
  ['参数错误',[invalid],/参数未通过校验/],
  ['未提供的工具',[call('invalid-X',{})],/名称不在本轮清单/],
  ['仅返回文字','invalid-X 画好了',/没有调用工具/],
]){
  test(type+'可纠正一次并返回 sketch_draw 提案，仍需页面授权',async t=>{
    const sent=simulate(t,answer,[valid]);
    const output=await run();
    assert.equal(output.kind,'operation');
    assert.equal(output.name,'sketch_draw');
    assert.equal(output.continueTask,true);
    assert.equal(output.repaired,true);
    assert.deepEqual(output.args,{objects});
    assert.equal(sent.length,2);
    assert.match(system(sent[0]),/从零绘制.*sketch_draw/);
    assert.match(system(sent[0]),/sketch_icons.*file/);
    assert.match(system(sent[0]),/sketch_read/);
    assert.match(system(sent[1]),reason);
    assert.ok(!JSON.stringify(sent[1]).includes('invalid-X'));
    assert.deepEqual(sent[1].messages.slice(1),sent[0].messages.slice(1));
    assert.deepEqual(sent[1].tools,sent[0].tools);
  });
}

test('有效调用不重复，纠正后仍无效就拒绝',async t=>{
  const sent=simulate(t,[valid],[invalid],[invalid],[valid]);
  const first=await run();
  assert.equal(first.name,'sketch_draw');
  assert.equal(first.repaired,undefined);
  assert.equal(sent.length,1);
  await assert.rejects(run({settings:{...settings,access:'direct'}}),/未执行操作/);
  assert.equal(sent.length,3);
});

test('多调用在第一轮或纠正轮都拒绝，不挑一项执行',async t=>{
  const sent=simulate(t,[valid,invalid],[invalid],[valid,valid],[valid]);
  await assert.rejects(run(),/未执行操作/);
  assert.equal(sent.length,1);
  await assert.rejects(run(),/未执行操作/);
  assert.equal(sent.length,3);
});

test('只读、没有可写原生方法、忙碌、菜单拒绝、传输失败均不重试',async t=>{
  const sent=simulate(t,[valid],[invalid],[invalid],[refused],new Response('Unavailable',{status:503}));
  await assert.rejects(run({settings:{...settings,access:'read'}}),/未执行操作/);
  assert.equal(sent.length,1);
  assert.doesNotMatch(system(sent[0]),/sketch_draw/);
  await assert.rejects(run({operations:reads}),/未执行操作/);
  assert.equal(sent.length,2);
  await assert.rejects(run({page:{...page,busy:true}}),/未执行操作/);
  assert.equal(sent.length,3);
  await assert.rejects(run(),/未执行操作/);
  assert.equal(sent.length,4);
  await assert.rejects(run(),/模型请求失败/);
  assert.equal(sent.length,5);
});

test('外部模型未授权时不重试，获准纠正也不会看到本机 MCP 工具或首次无效输出',async t=>{
  const sent=simulate(t,[invalid],[invalid],[valid]);
  const external={settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'unit-test-private'},
    operations:[draw,{...draw,name:'mcp__0__local_only'}],history:[{ask:'private-question',text:'private-result'}]};
  await assert.rejects(run(external),/未执行操作/);
  assert.equal(sent.length,1);
  assert.doesNotMatch(JSON.stringify(sent[0]),/sketch_draw|private-question|private-result|mcp__0__local_only/);
  assert.equal((await run({...external,sharePage:true})).repaired,true);
  assert.equal(sent.length,3);
  assert.deepEqual(sent[1].messages.slice(1),sent[2].messages.slice(1));
  assert.deepEqual(sent[1].tools,sent[2].tools);
  assert.doesNotMatch(JSON.stringify(sent),/invalid-X|unit-test-private|mcp__0__local_only/);
});

test('组图能用固定的原生参数修改唯一文字，不向未授权模型发送图层或页面定义',async t=>{
  const args={change:[{id:'@text:Review',text:'Ready',color:'#205BB3'}]};
  const sent=simulate(t,[call('figure_draw',args)]);
  const result=await run({tool:'figsmith',text:'把 Review 改成 Ready，并改成蓝色',
    settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'audit-key'},
    page:{...page,details:{objects:['private-canvas-data']}},
    history:[{ask:'private-chat',text:'private-reply'}],
    registered:['figure_draw','page_operate'],
    operations:[{name:'figure_draw',description:'private-iframe-description',inputSchema:{type:'object'}}],
  });
  assert.equal(result.name,'figure_draw');
  assert.deepEqual(result.args,args);
  const method=sent[0].tools.find(t=>t.function.name==='figure_draw').function;
  assert.equal(method.parameters.properties.change.items.properties.id.type,'string');
  assert.doesNotMatch(JSON.stringify(sent),/private-|audit-key|page_operate/);
});

test('请求中止时直接停止，不发起纠正轮',async t=>{
  const controller=new AbortController();
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    controller.abort();
    controller.signal.throwIfAborted();
  });
  await assert.rejects(runPi(request,controller.signal),{name:'AbortError'});
  assert.equal(calls,1);
});

const plan={title:'观察流程',stages:['开始|观察样本|microscope','结束|记录结果|notebook'],
  mechanisms:['输入|处理|输出'],note:'仅作流程示例'};
const diagramCall=call('sketch_diagram',plan);
const planning={
  settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'test-key-only'},
  text:'从零画一张观察流程示意图',operations:[diagramMethod],
  page:{...page,subject:'private-title',details:{layers:['private-layer']},content:'private-body'},
  actions:[{id:'tool:example-cell',label:'private-label'}],
  history:[{ask:'private-question',text:'private-answer'}],
};

test('图结构规划只发送本次提问与唯一的固定方法，本机和外部均不发送画板或历史',async t=>{
  const sent=simulate(t,[diagramCall],[diagramCall],[diagramCall]);
  for(const extra of [{},{sharePage:true},{settings}]){
    const result=await run({...planning,...extra});
    assert.equal(result.name,'sketch_diagram');
    assert.equal(result.kind,'operation');
    assert.deepEqual(result.args,plan);
    assert.ok(!result.continueTask);
  }
  assert.equal(sent.length,3);
  for(const body of sent){
    assert.deepEqual(body.tools.map(t=>t.function.name),['sketch_diagram']);
    assert.deepEqual(body.tools[0].function.parameters,diagramMethod.inputSchema);
    assert.match(system(body),/只调用一次 sketch_diagram/);
    const user=body.messages.slice(1);
    assert.equal(user.length,1);
    const parts=Array.isArray(user[0].content)?user[0].content.map(p=>p.text):[user[0].content];
    assert.deepEqual(parts,[JSON.stringify({text:planning.text})]);
    assert.doesNotMatch(JSON.stringify(body),/private-|test-key-only|continueTask|page_operate|clarify|sketch_icons/);
  }
});

test('规划通道拒绝错误页面、只读模式、混用工具以及夹带自定义字段',async t=>{
  const sent=simulate(t);
  for(const extra of [
    {tool:'sigcurve'},
    {settings:{...settings,access:'read'}},
    {operations:[diagramMethod,draw]},
    {operations:[{...diagramMethod,description:'private-label'}]},
    {operations:[{...diagramMethod,inputSchema:{...diagramMethod.inputSchema,private:'data'}}]},
  ])await assert.rejects(run({...planning,...extra}),/固定的绘图规划/);
  assert.equal(sent.length,0);
});

test('图结构必须符合规定格式，纠正时仍只有一个方法，不允许连续多调用',async t=>{
  const invalidPlans=[
    {stages:['A|B|cell']},{stages:Array(6).fill('A|B|cell')},
    {stages:['A|B|cell','A||cell']},{stages:['A|B|cell','A|B|标签']},
    {mechanisms:['A|B']},{mechanisms:Array(5).fill('A|B|C')},{continueTask:true}
  ];
  const sent=simulate(t,...invalidPlans.flatMap(extra=>[[call('sketch_diagram',{...plan,...extra})],[diagramCall]]),
    [diagramCall,diagramCall],[diagramCall]);
  for(const extra of invalidPlans){
    const result=await run(planning);
    assert.equal(result.repaired,true,JSON.stringify(extra));
    assert.deepEqual(result.args,plan);
    assert.deepEqual(sent.at(-1).tools.map(t=>t.function.name),['sketch_diagram']);
    assert.doesNotMatch(JSON.stringify(sent.at(-1)),/private-|clarify|continueTask/);
  }
  await assert.rejects(run(planning),/未执行操作/);
  assert.equal(sent.length,invalidPlans.length*2+1);
});

import {pathwayMethod} from '../app/shared/pathway.ts';

const pathwayRequest={...planning,tool:'figsmith',text:'新建一张从 A 到 B 的机制图',operations:[pathwayMethod]};
const pathway={
  title:'A 到 B',
  nodes:[
    {id:'A',label:'A',band:'membrane',symbol:'receptor'},
    {id:'B',label:'B',band:'cytoplasm',symbol:'protein'},
  ],
  edges:[{from:'A',to:'B',kind:'activation'}],
};
const pathwayCall=call('figure_pathway',pathway);

test('组图新建机制图只传本轮文字和固定的 figure_pathway，即使已允许页面共享',async t=>{
  const sent=simulate(t,[pathwayCall],[pathwayCall],[pathwayCall]);
  for(const extra of [{},{sharePage:true},{settings:{...settings,access:'direct'}}]){
    const result=await run({...pathwayRequest,...extra});
    assert.equal(result.kind,'operation');
    assert.equal(result.name,'figure_pathway');
    assert.deepEqual(result.args,pathway);
    assert.ok(!result.continueTask);
    assert.equal(result.repaired,undefined);
  }
  assert.equal(sent.length,3);
  for(const body of sent){
    assert.deepEqual(body.tools.map(t=>t.function.name),['figure_pathway']);
    assert.deepEqual(body.tools[0].function.parameters,pathwayMethod.inputSchema);
    assert.equal(body.tools[0].function.description,pathwayMethod.description);
    assert.equal(body.messages.length,2);
    const {role,content}=body.messages[1];
    assert.equal(role,'user');
    assert.deepEqual(Array.isArray(content)?content.map(p=>p.text):[content],[JSON.stringify({text:pathwayRequest.text})]);
    assert.doesNotMatch(JSON.stringify(body),/private-|test-key-only|continueTask|page_operate|sketch_diagram|figure_draw/);
  }
});

test('组图规划在发送前拒绝只读、其他页面、混入工具或伪造的参数定义',async t=>{
  const sent=simulate(t);
  for(const extra of [
    {settings:{...settings,access:'read'}},{tool:'biosketcher'},
    {operations:[pathwayMethod,diagramMethod]},
    {operations:[{...pathwayMethod,description:'private-layer'}]},
    {operations:[{...pathwayMethod,inputSchema:{...pathwayMethod.inputSchema,additionalProperties:true}}]},
  ])await assert.rejects(run({...pathwayRequest,...extra}),/固定的绘图规划/);
  assert.equal(sent.length,0);
});

test('组图规划的悬空连线只纠正一次，纠正时不发回错误内容',async t=>{
  const broken=call('figure_pathway',{...pathway,edges:[{...pathway.edges[0],to:'missing_private'}]});
  const sent=simulate(t,[broken],[pathwayCall],[broken],[broken],[pathwayCall]);
  const output=await run(pathwayRequest);
  assert.equal(output.repaired,true);
  assert.deepEqual(output.args,pathway);
  assert.equal(sent.length,2);
  assert.match(system(sent[1]),/figure_pathway.*连线/);
  assert.deepEqual(sent[1].tools,sent[0].tools);
  assert.deepEqual(sent[1].messages.slice(1),sent[0].messages.slice(1));
  assert.doesNotMatch(JSON.stringify(sent[1]),/missing_private|private-|test-key-only/);
  await assert.rejects(run(pathwayRequest),/未执行操作/);
  assert.equal(sent.length,4);
});

test('组图规划拒绝重复节点、孤立节点、自连、伪造图标和夹带的额外指令',async t=>{
  const [a,b]=pathway.nodes;
  const invalid=[
    {nodes:[a,b,a]}, {nodes:[a,b,{...b,id:'C'}]},
    {edges:[...pathway.edges,{from:'A',to:'A',kind:'binding'}]},
    {nodes:[a,{...b,symbol:'file:///private-icon.svg'}]},
    {edges:[{...pathway.edges[0],command:'private-action'}]}, {continueTask:true},
  ];
  const sent=simulate(t,...invalid.flatMap(extra=>Array(2).fill([call('figure_pathway',{...pathway,...extra})])));
  for(const extra of invalid)await assert.rejects(run(pathwayRequest),/未执行操作/,JSON.stringify(extra));
  assert.equal(sent.length,invalid.length*2);
  assert.doesNotMatch(JSON.stringify(sent),/private-|file:\/\//);
});

test('当前页之外的命令和原生方法不会进入模型菜单',async t=>{
  const sent=simulate(t,[valid]);
  const result=await run({operations:[draw,{...draw,name:'stats_analyze'},{...draw,name:'page_untested'}],
    actions:[...request.actions,{id:'open:figsmith',label:'打开组图'},{id:'panel:copilot',label:'另一个助手'}]});
  assert.equal(result.name,'sketch_draw');
  assert.doesNotMatch(JSON.stringify(sent),/stats_analyze|page_untested|open:figsmith|panel:copilot/);
});

test('扩展图只允许向原图添加相连的新节点，不发送对话或其他页面字段',async t=>{
  const extension={nodes:[{id:'C',label:'新节点',band:'nucleus',symbol:'dna'}],
    edges:[{from:'B',to:'C',kind:'activation'}]};
  const sent=simulate(t,[call('figure_pathway',extension)]);
  const query={...pathwayRequest,settings,base:pathway,text:'太简单了，复杂一点。'};
  const out=await run(query);
  assert.deepEqual(out.args.nodes,[...pathway.nodes,...extension.nodes]);
  assert.deepEqual(out.args.edges,[...pathway.edges,...extension.edges]);
  assert.equal(out.args.title,pathway.title);
  assert.doesNotMatch(JSON.stringify(sent),/private-/);
  await assert.rejects(run({...query,settings:{...settings,provider:'deepseek'},sharePage:false}),/无权续画/);
  assert.equal(sent.length,1);
});

test('组图普通对话能选择已注册的原生排版器，切页后不可沿用',async t=>{
  const sent=simulate(t,[pathwayCall],[valid]);
  const result=await run({tool:'figsmith',text:'帮我画一个肺癌',planner:'figure_pathway',operations:[{...draw,name:'figure_draw'}]});
  assert.equal(result.name,'figure_pathway');
  assert.deepEqual(sent[0].tools.find(t=>t.function.name==='figure_pathway').function.parameters,pathwayMethod.inputSchema);
  await run({planner:'figure_pathway'});
  assert.ok(!sent[1].tools.some(t=>t.function.name==='figure_pathway'));
});

test('闲聊、解释和只读追问接受普通文本。明确问原因时直连模式也不提供写入工具',async t=>{
  const sent=simulate(t,'因为两端附着在图形上，移动方框时线也会移动。','端点仍跟着原来的方框。');
  const answer=await run({text:'为什么箭头能跟着方框移动？',settings:{...settings,access:'direct'}});
  assert.equal(answer.kind,'answer');
  assert.match(answer.text,/附着/);
  assert.ok(!sent[0].tools.some(t=>['sketch_draw','request_action'].includes(t.function.name)));
  assert.notEqual(sent[0].tool_choice,'required');
  const next=await run({settings:{...settings,access:'read'},page:{...page,busy:true},text:'那拖动后呢？'});
  assert.equal(next.kind,'answer');
  assert.equal(sent.length,2);
});

test('私有追问只带同一服务已见过的问答，跳过页面、回执、其他工具和其他模型',async t=>{
  const sent=simulate(t,'甲和乙的区别是显示方式。','乙更合适。','请补充上下文。','请补充上下文。');
  const external={settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'test-key-only'},
    text:'甲乙有何区别？',prior:[],page:{...page,details:{doc:'private-project'}},
    history:[{ask:'private-previous',text:'private-receipt'}]};
  const first=await run(external);
  assert.ok(first.ref);
  const next={...external,prior:[first.ref],text:'那我选哪个？'};
  await run(next);
  await run({...next,tool:'figsmith'});
  await run({...next,settings:{...external.settings,model:'second'}});
  assert.match(JSON.stringify(sent[1]),/甲和乙的区别/);
  assert.doesNotMatch(JSON.stringify(sent.slice(2)),/甲和乙的区别/);
  assert.doesNotMatch(JSON.stringify(sent),/private-|test-key-only/);
});

test('未共享的操作只能继续用户原话中的剩余要求，模型不能追加自己的任务',async t=>{
  const op=nextStep=>[call('cytocount_dilution',{factor:7.5,nextStep})];
  simulate(t,op('隐藏网格'),op('删除项目'));
  const q={tool:'cytocount',registered:['cytocount_dilution'],text:'稀释倍数设为7.5，再隐藏网格',
    settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'test-key-only'}};
  const first=await run(q);
  assert.equal(first.continueTask,'隐藏网格');
  assert.deepEqual(first.args,{factor:7.5});
  assert.equal((await run(q)).continueTask,false);
});

test('样本和门名称只在本机解析，模型只看到当前序号，追问也不带真实编号',async t=>{
  const sent=simulate(t,[call('request_action',{id:'ordinal:gate-2'})],'可以。');
  const q={tool:'flowcyto',prior:[],text:'查看第二个门',
    actions:[{id:'tool:gate:private-1',label:'private-first'},{id:'tool:gate:private-2',label:'private-second'}],
    settings:{...settings,provider:'custom',baseUrl:'https://model.invalid/v1',key:'test-key-only'}};
  const result=await run(q);
  assert.equal(result.id,'tool:gate:private-2');
  await run({...q,prior:[result.ref],text:'能继续吗？'});
  assert.match(JSON.stringify(sent),/ordinal:gate-2/);
  assert.doesNotMatch(JSON.stringify(sent),/private-/);
});
