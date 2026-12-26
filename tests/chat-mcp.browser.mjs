// Chrome -> local Pi (scripted model) -> approval -> real MCP HTTP transport.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {z} from 'zod';
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import {startPiFixture} from './pi-fixture.mjs';

const methods=[], calls=[], errors=[];
const mcpTool=payload=>payload.tools.find(t=>t.function.name.startsWith('mcp__'))?.function;
const fixture=await startPiFixture({respond({input,payload}){
  const tool=mcpTool(payload);
  const ref=input.text.match(/[A-Z]\d+/)?.[0];
  return tool&&ref?{name:tool.name,args:{ref}}:{name:'read_page',args:{}};
}});

// Stateless MCP server. Only the server knows the receipt before tools/call.
const server=createServer(async(req,res)=>{
  if(req.url!=='/mcp'||(req.headers.origin&&req.headers.origin!==fixture.origin))return res.writeHead(403).end();
  res.setHeader('Access-Control-Allow-Origin',fixture.origin);
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type, MCP-Protocol-Version, Mcp-Session-Id');
  if(req.method==='OPTIONS')return res.writeHead(204).end();
  if(req.method!=='POST')return res.writeHead(405).end();

  const mcp=new McpServer({name:'tickets',version:'1.0.0'});
  mcp.registerTool('echo_ticket',{description:'查询工单回执',inputSchema:{ref:z.string()}},async({ref})=>{
    const receipt=ref+' / '+randomUUID();
    calls.push(receipt);
    return {content:[{type:'text',text:receipt}]};
  });
  try{
    let raw='';
    for await(const part of req)raw+=part;
    const message=JSON.parse(raw);
    methods.push(message);
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    await mcp.connect(transport);
    res.once('close',()=>void mcp.close());
    await transport.handleRequest(req,res,message);
  }catch(error){
    errors.push(error.message);
    if(!res.headersSent)res.writeHead(500);
    res.end();
  }
});

let browser;
try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=route.request().url();
    if([fixture.origin,origin].includes(new URL(url).origin))return route.continue();
    errors.push(url);
    return route.abort();
  });
  const ask=page.locator('.ask'), dialog=page.locator('dialog.bp-settings');
  const input=ask.locator('form textarea'), turns=ask.locator('.turn');
  const button=(name,root=ask)=>root.getByRole('button',{name,exact:true});
  const settings=()=>ask.locator('.mode button[title=助手设置]').click();
  async function send(text){
    const turn=turns.nth(await turns.count());
    const count=fixture.requests.length;
    await input.fill(text);
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===fixture.origin+'/__bp/pi'),input.press('Enter')
    ]);
    const result=await response.json();
    assert.ok(response.ok(),result.error);
    assert.equal(fixture.requests.length,count+1);
    assert.equal(fixture.requests.at(-1).text,text);
    await turn.waitFor();
    return turn;
  }

  await page.goto(fixture.origin+'/?tool=cytocount');
  await settings();
  await dialog.getByLabel('模型服务').selectOption('local');
  await dialog.getByLabel('服务地址',{exact:true}).fill(fixture.settings.baseUrl);
  await dialog.getByLabel('模型名称').fill(fixture.settings.model);
  await dialog.getByLabel('操作权限').selectOption('confirm');
  await button('添加服务',dialog).click();
  assert.equal(await dialog.getByLabel('所属页面').inputValue(),'cytocount');
  await dialog.getByLabel('MCP 名称').fill('tickets');
  await dialog.getByLabel('MCP 地址').fill(origin+'/mcp');
  await button('添加',dialog).click();
  const entry=dialog.getByRole('article',{name:'tickets'});
  await button('测试 MCP',entry).click();
  await entry.getByText(/echo_ticket/).first().waitFor();
  assert.deepEqual(methods.slice(0,3).map(m=>m.method),['initialize','notifications/initialized','tools/list']);
  await button('保存设置',dialog).click();

  const question='帮我查一下工单 A17 的回执';
  const first=await send(question);
  const advertised=mcpTool(fixture.payloads.at(-1));
  assert.match(advertised.name,/^mcp__\d+__echo_ticket$/);
  assert.equal(advertised.parameters.properties.ref.type,'string');
  await button('确认执行',first).waitFor();
  assert.equal(methods.some(m=>m.method==='tools/call'),false);
  await button('确认执行',first).click();
  await first.getByText(/A17 \/ [\da-f-]{36}/).first().waitFor();
  assert.equal(calls.length,1);
  assert.ok((await first.innerText()).includes(calls[0]));
  const request=methods.find(m=>m.method==='tools/call');
  assert.equal(request.params.name,'echo_ticket');
  assert.deepEqual(request.params.arguments,{ref:'A17'});

  // A saved transcript must neither lose the real result nor replay the call.
  await page.reload();
  await turns.filter({hasText:calls[0]}).waitFor();
  await button('新建对话').click();
  await turns.waitFor({state:'hidden'});
  await button('对话列表').click();
  await ask.locator('.chat-row button').filter({hasText:question}).click();
  await turns.filter({hasText:calls[0]}).waitFor();
  assert.equal(await button('确认执行').count(),0);

  const before=methods.length;
  await page.evaluate(()=>window.bioplatform.open('biosketcher'));
  await ask.locator('[aria-busy=false].say').waitFor({state:'attached'});
  await send('查工单 A17');
  assert.equal(mcpTool(fixture.payloads.at(-1)),undefined);
  assert.equal(methods.length,before,'不应在其他页面发现或调用计数页服务');
  assert.equal(fixture.requests.at(-1).history,undefined);
  await page.evaluate(()=>window.bioplatform.open('cytocount'));
  await turns.filter({hasText:calls[0]}).waitFor();
  const second=await send('再查一下工单 B39');
  await button('取消',second).click();
  await button('确认执行',second).waitFor({state:'hidden'});
  await settings();
  await dialog.getByLabel('操作权限').selectOption('read');
  await button('保存设置',dialog).click();
  const third=await send('请查询工单 C51');
  assert.equal(mcpTool(fixture.payloads.at(-1)),undefined);
  assert.equal(await button('确认执行',third).count(),0);
  assert.equal(methods.filter(m=>m.method==='tools/call').length,1);
  assert.deepEqual(errors,[]);
  console.log('对话中的本机 MCP 发现、参数、确认、真实回执、历史恢复、取消与只读检查通过。');
}finally{
  server.closeAllConnections();
  await Promise.all([browser?.close(),fixture.close(),new Promise(resolve=>server.close(resolve))]);
}
