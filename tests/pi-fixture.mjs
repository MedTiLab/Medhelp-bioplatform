import {resources,desktopPreview} from './desktop-client.mjs';
// Only the model is simulated. The HTTP server, Pi SDK, streaming decoder,
// permission checks and every page callback are the same as in the app.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import { serveOptions } from '../app/preview.mjs';

const listen = async server => {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
};
export async function startPiFixture({respond}={}) {
  const requests=[], payloads=[];
  const provider=createServer(async (req,res)=>{
    if(req.url==='/v1/models'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:[{id:'test'},{id:'test-2'}]}));return;}
    if(req.url !== '/v1/chat/completions') { res.writeHead(404); res.end(); return; }
    let body='';
    for await(const part of req) body+=part;
    const payload=JSON.parse(body);
    const content=payload.messages.at(-1).content;
    const input=JSON.parse(Array.isArray(content)?content[0].text:content);
    requests.push(input);
    payloads.push(payload);
    const {text}=input;
    if (text==='延迟回复') await new Promise(r=>setTimeout(r,800));
    if (text==='跳转') { res.writeHead(307,{Location:'/redirected'}); res.end(); return; }
    const id=text.startsWith('执行 ')?text.slice(3):null;
    const name=id?'request_action':text==='可用操作'?'list_actions':'read_page';
    const args=id?{id:/^(open|host|option|panel):/.test(id)?id:'tool:'+id}:{};
    const override=respond?.({input,payload});
    const call={ index:0, id:'call_1', type:'function', function:{name:override?.name??name,arguments:JSON.stringify(override?.args??args)} };
    const calls=text==='两次调用'?[call,{...call,id:'call_2',index:1}]:[call];
    const invented=text==='编造数字';
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
      id:'chatcmpl-pi',object:'chat.completion.chunk',model:'test',created:1,
      choices:[{index:0,delta,finish_reason}]
    })+'\n\n');
    chunk({role:'assistant',...(invented?{content:'实验结果为 99881'}:{tool_calls:calls})});
    chunk({},invented?'stop':'tool_calls');
    res.end('data: [DONE]\n\n');
  });
  const port=await listen(provider);
  const probe=createServer(), appPort=await listen(probe);
  await new Promise(r=>probe.close(r));
  const server=resources?await desktopPreview(appPort):await preview(serveOptions(appPort,resolve(process.env.BP_TEST_WEB_ROOT||'dist/app')));
  return {
    origin:'http://127.0.0.1:'+appPort, requests, payloads,
    settings:{mode:'pi',provider:'local',model:'test',baseUrl:'http://127.0.0.1:'+port+'/v1',access:'confirm'},
    async close(){
      await server.close();
      provider.closeAllConnections();
      await new Promise(r=>provider.close(r));
    }
  };
}
