import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {openSync,existsSync,createReadStream,createWriteStream,realpathSync,statSync,readFileSync,unlinkSync,mkdirSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {basename,dirname,extname,isAbsolute,join,sep} from 'node:path';
import {SHOWN,availableAction} from '../shared/tools.ts';

export function tokenPath(port){
  return join(homedir(),'.bioplatform/mcp','page-'+port+'.token');
}
const READS=['read','actions','operations','look','text','inspect'], WRITES=['run','invoke','act','give','open'];
const READ_METHODS=new Set(['pstash_summary','bondsmith_check','figure_read','figure_icons','stats_read_data','sketch_read','sketch_icons']);
const nativeReads=new Map([
  ['stats_native_run_descriptive',['sigcurve','run_descriptive','计算描述统计。']],
  ['stats_native_check_assumptions',['sigcurve','check_assumptions','检查分布和方差等检验前提。']],
  ['stats_native_run_hypothesis_test',['sigcurve','run_hypothesis_test','按指定方法比较两组数据。']],
  ['image_native_list_fixtures',['pixelogy','list_fixtures','列出 Pixelogy 原生 MCP 的内置示例。不打开或更改当前图像。']],
  ['image_native_sniff_format',['pixelogy','sniff_format','用 Pixelogy 原生 MCP 识别提供的 Base64 文件头。不接受路径，不读取当前图像。']],
]);

// The desktop bundle can run without the source checkouts or Node's TS loader.
// Discover capabilities without starting a server or accepting a module path.
async function nativeRequest({op,name,args,tool},signal){
  const file=new URL('./native.mjs',import.meta.url);
  const native=existsSync(file)?await import(file.href):undefined;
  const available=native?.nativeServers()??[];
  if(op==='capabilities'){
    const operations=[];
    for(const [name,[server,method,description]] of nativeReads){
      if(!available.includes(server)||tool&&tool!==server)continue;
      const inputSchema=native.nativeInputSchema(server,method);
      if(server==='sigcurve'){
        inputSchema.required=inputSchema.required.filter(k=>k!=='columns'&&k!=='rows');
        inputSchema.dependencies={columns:['rows'],rows:['columns']};
      }
      const scope=server==='sigcurve'?'SigCurve 原生 MCP 独立复核，不改项目。默认读取当前完整的 column 表，不支持排除项。也可同时提供列名 columns 和逐行数值 rows，空值为 null。':'';
      operations.push({name,readOnly:true,description:description+scope,inputSchema});
    }
    return {operations};
  }
  const [server,method]=nativeReads.get(name)??[];
  if(op!=='call'||!available.includes(server))throw Error('原生方法不可用。');
  return native.callNativeTool(server,method,args,signal);
}

export async function nativeOperations(tool){
  return (await nativeRequest({op:'capabilities',tool})).operations;
}

// Files come from and go to places the MCP client names. A page only ever sees and suggests a file name.
const place=path=>{
  const full=typeof path==='string'?path.replace(/^~(?=\/)/,homedir()):'';
  if(!isAbsolute(full)||full.split(sep).some(part=>part.startsWith('.')))throw Error('请写完整路径，不能是隐藏文件或隐藏文件夹：'+path);
  return full;
};
const safeName=name=>(basename(String(name??'').replaceAll('\\','/')).replace(/[\x00-\x1f:]/g,'_').slice(-180).replace(/^\.+/,'_'))||'export';
function outputDir(path){
  // Resolve the existing ancestor before creating a child under a link.
  const folder=place(path);
  let parent=folder;
  while(!existsSync(parent)&&parent!==dirname(parent))parent=dirname(parent);
  place(realpathSync(parent));
  return folder;
}
function incoming(files){
  if(!Array.isArray(files)||!files.length||files.length>50)throw Error('请给出 1 到 50 个文件。');
  return files.map(f=>{
    if(typeof f?.text==='string')return {name:safeName(f.name||'data.csv'),text:f.text};
    let path;
    try{path=realpathSync(place(f?.path));}catch(e){throw e.code?Error('找不到文件：'+f.path):e;}
    place(path);
    const info=statSync(path);
    if(!info.isFile())throw Error('这不是文件：'+f.path);
    if(info.size>1.5e9)throw Error('文件太大：'+f.path);
    return {name:basename(f.path),path};
  });
}
async function store(job,name,stream){
  const usual=join(homedir(),'Downloads','BioPlatform');
  for(const folder of job.folder?[job.folder]:[usual,join(homedir(),'BioPlatform')]){
    try{mkdirSync(outputDir(folder),{recursive:true});place(realpathSync(folder));}catch(e){if(job.folder||folder!==usual)throw e;continue;}
    const ext=extname(name), stem=name.slice(0,name.length-ext.length);
    for(let n=1;n<500;n++){
      const path=join(folder,n===1?name:stem+' ('+n+')'+ext);
      // Never replaces a file that is already there.
      let fd;
      try{fd=openSync(path,'wx',0o600);}catch(e){if(e.code==='EEXIST')continue;if(job.folder||folder!==usual)throw e;break;}
      try{await pipeline(stream,createWriteStream(path,{fd}));return path;}
      catch(e){rmSync(path,{force:true});throw e;}
    }
  }
  throw Error('没能保存文件。');
}

// Browser and stdio are separate principals. A browser can share its own tab,
// never ask for a different tab. Only the local stdio process reads the token.
export function pageBridge(port){
  const host='127.0.0.1:'+port,token=randomUUID(),tabs=new Map(),jobs=new Map();
  const nativeJobs=new Set();
  let initialized=false;
  return {name:'bp-page-mcp',configurePreviewServer(server){
    const finish=(job,data)=>{
      jobs.delete(job.id);clearTimeout(job.timer);job.send(job.saved.length?{...data,saved:job.saved}:data);
    };
    server.httpServer.once('close',()=>{
      for(const job of nativeJobs)job.abort();
      if(initialized){
        // Never remove a newer server's token if this port has been reused.
        const path=tokenPath(port);
        try{if(readFileSync(path,'utf8')===token)unlinkSync(path);}catch{ /* May already be gone. */ }
      }
      for(const tab of tabs.values())tab.res.end();
      for(const job of jobs.values())finish(job,{error:'页面服务已关闭。'});
    });
    server.middlewares.use('/__bp/mcp',async(req,res)=>{
      const send=(data,status=200)=>{
        if(res.destroyed||res.writableEnded)return;
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));
      };
      const client=req.url==='/call'&&!req.headers.origin&&req.headers.authorization==='Bearer '+token;
      const page=req.headers.origin==='http://'+host&&req.headers['x-bp-action']==='page';
      const made=req.url==='/made';
      if(req.headers.host!==host||req.method!=='POST'||req.headers['content-type']!==(made?'application/octet-stream':'application/json')||
        (req.url==='/call'?!client:!page))return send({},403);
      if(made){
        const job=jobs.get(req.headers['x-bp-job']);
        if(!job||job.tab.id!==req.headers['x-bp-tab']||!job.saves||job.saved.length>=50)return send({},409);
        try{
          const path=await store(job,safeName(decodeURIComponent(req.headers['x-bp-name']??'')),req);
          job.saved.push(path);return send({});
        }catch(e){return send({error:e.message},500);}
      }
      let body='',args;
      // An answer may carry a picture of the page.
      const limit=req.url==='/answer'?4e7:4e6;
      try{
        req.setEncoding('utf8');
        for await(const chunk of req){
          body+=chunk;
          if(body.length>limit)return send({},413);
        }
        args=JSON.parse(body);
        if(!args||typeof args!=='object')return send({},400);
      }catch{return send({},400);}
      if(req.url==='/native'){
        // Discovery only inspects installed files. A tab opening while both
        // workers are occupied must still receive the complete catalog.
        const calling=args.op==='call';
        if(calling&&nativeJobs.size>=2)return send({error:'原生服务忙，请稍后重试。'},429);
        const job=new AbortController();
        const signal=AbortSignal.any([job.signal,AbortSignal.timeout(20000)]);
        if(calling)nativeJobs.add(job);
        res.once('close',()=>job.abort());
        try{return send(await nativeRequest(args,signal));}
        catch(e){return send({error:signal.aborted?'原生请求已取消或超时。':e.message},signal.aborted?504:400);}
        finally{nativeJobs.delete(job);}
      }
      if(req.url==='/connect'){
        if(tabs.size>=32 || args.tool!=='home'&&!SHOWN.some(t=>t.id===args.tool) || !['read','confirm','direct'].includes(args.access))
          return send({},400);
        if(!initialized){
          try {
            const path=tokenPath(port);
            mkdirSync(join(path,'..'),{recursive:true,mode:0o700});
            const tmp=path+'.'+randomUUID();
            writeFileSync(tmp,token,{mode:0o600,flag:'wx'});renameSync(tmp,path);initialized=true;
          }catch{return send({error:'无法初始化本机 MCP 连接。'},500);}
        }
        const tab={id:randomUUID(),tool:args.tool,access:args.access,window:String(args.window??'').slice(0,40),res};
        tabs.set(tab.id,tab);
        res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        res.write(JSON.stringify({connected:tab.id})+'\n');
        res.on('close',()=>{
          tabs.delete(tab.id);
          for(const job of jobs.values())if(job.tab===tab)finish(job,{error:'页面已离开或停止共享，请重新读取。'});
        });
        return;
      }
      if(req.url==='/take'){
        const job=jobs.get(args.id), file=job?.files?.[args.index];
        if(!Number.isInteger(args.index)||!file||job.tab.id!==args.tab)return send({},409);
        res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store'});
        if(file.text!==undefined)return res.end(file.text);
        return pipeline(createReadStream(file.path),res).catch(()=>res.destroy());
      }
      if(req.url==='/answer'){
        const job=jobs.get(args.id);
        if(!job||job.tab.id!==args.tab)return send({},409);
        if(Array.isArray(args.result?.actions))
          args.result.actions=args.result.actions.filter(a=>availableAction(a?.id));
        finish(job,args.result);return send({});
      }
      if(!client)return send({},403);
      if(args.op==='pages')return send({pages:[...tabs.values()].map(({id,tool,access,window})=>({id,tool,access,...(window?{window}:{})}))});
      const tab=tabs.get(args.tab);
      if(!tab)return send({error:'没有此页面，请重新列出已共享页面。'});
      if(![...READS,...WRITES].includes(args.op))return send({},400);
      if(args.op==='invoke'&&(nativeReads.has(args.name)||READ_METHODS.has(args.name)&&tab.access==='read'))args.op='inspect';
      if(args.op==='inspect'&&!READ_METHODS.has(args.name)&&!nativeReads.has(args.name))return send({},400);
      if(WRITES.includes(args.op)&&tab.access==='read')return send({error:'本页仅允许读取。'});
      if(args.op==='run'&&!availableAction(args.action))return send({error:'操作不可用，请重新读取当前页。'});
      if(args.op==='open'&&!SHOWN.some(t=>t.id===args.tool))return send({error:'没有这个工具。可选 '+SHOWN.map(t=>t.id+'（'+t.name+'）').join('、')});
      if(jobs.size>=32)return send({error:'请稍后重试。'});
      const id=randomUUID();
      const {files,folder,...order}=args;
      const job={tab,id,send,saved:[],saves:tab.access==='direct'&&['invoke','run','act','give'].includes(args.op)};
      try{
        if(folder)job.folder=outputDir(folder);
        if(args.op==='give'){job.files=incoming(files);order.files=job.files.map(f=>f.name);}
      }catch(e){return send({error:e.message});}
      const cancel=()=>{
        if(!jobs.has(id))return;
        tab.res.write(JSON.stringify({cancel:id})+'\n');
        finish(job,{error:'请求已取消或超时，请重新读取当前页。'});
      };
      job.timer=setTimeout(cancel,55000);res.once('close',cancel);
      jobs.set(id,job);
      tab.res.write(JSON.stringify({...order,id})+'\n');
    });
  }};
}
