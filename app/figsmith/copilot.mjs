// The UI never chooses a command, credentials, MCP URL or working directory.
// Each request gets its own FigSmith harness and returns only document diffs.
import {spawn} from 'node:child_process';
import {constants} from 'node:fs';
import {access,mkdtemp,readdir,rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {delimiter,dirname,isAbsolute,join,resolve} from 'node:path';
import {z} from 'zod';

const runner=resolve(import.meta.dirname,'../../.cache/figsmith-cli/copilot-runner');
const providers={codex:'Codex CLI',claude:'Claude Code'};
const tiers=['open_local_default','metrics_only_redaction','airgapped_local_only'];
const MiB=1024*1024;
const maxInput=32*MiB;
const motion=z.object({
  preset:z.enum(['tweet-16x9','social-square-1x1','reel-9x16','journal-abstract-16x9','talk-slide-16x9']),
  durationS:z.number().min(1).max(120),seamlessLoop:z.boolean(),backdrop:z.enum(['paper','obsidian','warm-desk']),
  paperTitle:z.string().max(2000).nullish(),doi:z.string().max(500).nullish(),keyFinding:z.string().max(4000).nullish()
}).strict();
const request=z.object({
  provider:z.enum(['codex','claude']),prompt:z.string().trim().min(1).max(MiB).refine(s=>!s.includes('\0')&&Buffer.byteLength(s)<=MiB),
  model:z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/).nullish(),
  effort:z.enum(['low','medium','high','xhigh','max']).nullish(),
  privacyTier:z.enum(tiers).nullish(),hasImageAttachment:z.boolean().optional(),
  timeoutMs:z.number().int().min(5000).max(420000).nullish(),dryRun:z.boolean().optional(),
  mode:z.enum(['build','animate']).optional(),motionBrief:motion.nullish(),
  activeDocJson:z.string().max(maxInput).nullish(),activeDocRev:z.number().int().min(0).max(4294967295).nullish()
}).strict();
const documentChange=z.object({
  documentId:z.string().min(1),rev:z.number().int().nonnegative(),tool:z.string(),created:z.boolean(),docJson:z.string().min(2)
});
class CopilotError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
function privacyTier(client){
  const level=value=>{
    const key=typeof value==='string'?value.trim().toLowerCase():'';
    if(!key||['open_local_default','open_local','open'].includes(key))return 0;
    if(['airgapped_local_only','airgapped','airgap'].includes(key))return 2;
    return 1; // Same fail-closed policy as FigSmith privacy.rs.
  };
  return tiers[Math.max(level(client),level(process.env.FIGSMITH_PRIVACY_TIER),level(process.env.FIGSMITH_PRIVACY_MODE))];
}
const airgap='本地隔离模式禁止使用云端 CLI。';
const pixels='仅指标模式禁止向云端发送图片。';
function prepare(input){
  if(!['direct','confirm'].includes(input?.access))throw new CopilotError(403,'只读模式不能运行 FigSmith Copilot。');
  const parsed=request.safeParse(input.request);
  if(!parsed.success||typeof input.sharePage!=='boolean')throw new CopilotError(400,'请检查 Copilot 的参数、模型和隐私选项。');
  const {activeDocJson,activeDocRev,motionBrief,...data}=parsed.data;
  data.privacyTier=privacyTier(data.privacyTier);
  if(data.privacyTier===tiers[2])throw new CopilotError(403,airgap);
  if(/^Active document\s*:/im.test(data.prompt))throw new CopilotError(400,'请只发送本轮输入，不要拼接画板信息。');
  const animate=data.mode==='animate';
  const edit=/^(?:(?:麻烦|请|帮我|请你|帮忙|直接|再|继续|please)\s*)*(?:编辑|修改|更改|改成|替换|删除|调整|移动|重命名|edit\b|update\b|modify\b|delete\b|restyle\b)|(?:当前|现有|已有|这张|原有)(?:的)?(?:图|画板|组图)|\b(?:current|existing|this) (?:figure|canvas|document)\b/i.test(data.prompt);
  if((animate||edit)&&(!input.sharePage||!activeDocJson))
    throw new CopilotError(403,'编辑或制作动画需要打开画板并允许共享当前页面。');
  if(input.sharePage&&activeDocJson){
    if(activeDocRev==null)throw new CopilotError(400,'缺少当前画板版本，请重新打开后重试。');
    const id=parse(activeDocJson)?.documentId;
    if(typeof id!=='string'||!id||/[\x00-\x1f]/.test(id))throw new CopilotError(400,'无法识别当前画板。');
    data.activeDocJson=activeDocJson;
    data.activeDocRev=activeDocRev;
    // Desktop's build prompt omits the synced document ID. Use only the
    // approved ID and revision. The native motion prompt already adds both.
    if(!animate)data.prompt='Active document: '+id+' (rev '+activeDocRev+')\n'+data.prompt;
    if(animate&&motionBrief){
      const {preset,durationS,seamlessLoop,backdrop}=motionBrief;
      data.motionBrief=data.privacyTier===tiers[0]?motionBrief:{preset,durationS,seamlessLoop,backdrop};
    }
  }
  if(data.privacyTier===tiers[1]&&(data.hasImageAttachment||
    /data:image\/|base64,(?:ivborw0kggo|\/9j\/|r0lgod|uklgr|sukq|tu0a)/i.test((data.prompt+(data.activeDocJson??'')).replace(/\s/g,''))))
    throw new CopilotError(403,pixels);
  data.timeoutMs??=420000;
  return data;
}

// GUI launches on macOS have a minimal PATH. Include nvm's CLI wrappers and
// Node, without loading a user shell or inheriting API keys from the preview.
async function environment(cwd,tier){
  const home=homedir(),nvm=join(home,'.nvm/versions/node');
  const versions=(await readdir(nvm).catch(()=>[])).filter(v=>/^v\d+\.\d+\.\d+$/.test(v))
    .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
  const dirs=[...(process.env.PATH??'').split(delimiter).filter(isAbsolute),join(home,'.local/bin'),
    dirname(process.execPath),...versions.map(v=>join(nvm,v,'bin')),'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin'];
  return {HOME:home,PATH:[...new Set(dirs)].join(delimiter),TMPDIR:cwd,LANG:'en_US.UTF-8',
    FIGSMITH_PRIVACY_TIER:tier,DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'};
}
function stopped(signal){
  return signal.reason?.name==='TimeoutError'?new CopilotError(504,'等待 Copilot 超时，已停止本轮。'):new CopilotError(499,'本轮 Copilot 已取消。');
}
function execute(context,file,args,stdin='',timeout=10000,limit=128*1024){
  const {env,cwd,signal}=context;
  if(signal.aborted)throw stopped(signal);
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd,env,detached:true,stdio:['pipe','pipe','ignore']});
    const chunks=[];
    let size=0,failure;
    function terminate(){
      if(!child.pid)return;
      // Close descendants too, including the underlying binary of the Codex JS launcher.
      try{process.kill(-child.pid,'SIGKILL');}catch{if(child.exitCode===null)child.kill('SIGKILL');}
    }
    const abort=()=>{failure=stopped(signal);terminate();};
    const timer=setTimeout(()=>{failure=new CopilotError(504,'等待 Copilot 超时，已停止本轮。');terminate();},timeout);
    signal.addEventListener('abort',abort,{once:true});
    child.once('error',()=>{failure??=new CopilotError(503,'无法启动本机 Copilot 组件。');});
    child.once('exit',terminate);
    child.once('close',code=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      if(failure)reject(failure);
      else resolve({code,text:Buffer.concat(chunks).toString('utf8')});
    });
    child.stdout.on('data',chunk=>{
      size+=chunk.length;
      if(size<=limit)chunks.push(chunk);
      else {failure=new CopilotError(413,'Copilot 返回的画板过大。');terminate();}
    });
    child.stdin.on('error',()=>{}); // A rejected command can exit before reading stdin.
    child.stdin.end(stdin);
  });
}
const parse=text=>{try{return JSON.parse(text);}catch{return null;}};
async function login(context,id){
  try{
    const {code,text}=await execute(context,id,id==='codex'?['login','status']:['auth','status','--json']);
    return code===0&&(id==='codex'||parse(text)?.loggedIn===true);
  }catch(error){
    if(context.signal.aborted)throw error;
    return false;
  }
}
async function detect(context,only){
  const tier=context.env.FIGSMITH_PRIVACY_TIER;
  const ready=await access(runner,constants.X_OK).then(()=>true,()=>false);
  const result=ready?await execute(context,runner,['detect']):null;
  const info=parse(result?.text);
  if(ready&&(result.code!==0||!Array.isArray(info?.providers)))throw new CopilotError(503,'FigSmith Copilot 检测失败，请检查本机组件。');
  const rows=await Promise.all(Object.entries(providers).filter(([id])=>!only||only===id).map(async([provider,displayName])=>{
    const entry=info?.providers.find(p=>p.provider===provider);
    const installed=entry?.available===true;
    const allowedUnderPrivacy=tier!==tiers[2]&&entry?.allowedUnderPrivacy!==false;
    const loggedIn=installed&&allowedUnderPrivacy&&await login(context,provider);
    const blockedReason=!allowedUnderPrivacy?airgap:!ready?'本机缺少 FigSmith Copilot 运行组件。':
      !installed?'未安装 '+displayName+'。':!loggedIn?displayName+' 未登录或无法验证登录状态。请在终端运行 '+provider+(provider==='codex'?' login':' auth login')+'。':null;
    return {provider,displayName,available:loggedIn,installed,loggedIn,allowedUnderPrivacy,blockedReason,localOnly:false,binaryPath:null,detectedModels:[]};
  }));
  return {available:rows.some(p=>p.available),providers:rows,privacyTier:tier,mcpHttpUrl:'',skillAvailable:info?.skillAvailable===true};
}
function response({code,text},data){
  const result=parse(text);
  if(result?.error||code!==0){
    const reason=new Map([['PRIVACY_PIXEL_REDACTED',pixels],['PRIVACY_AIRGAP_CLOUD_CLI_BLOCKED',airgap],
      ['INVALID','请检查组图请求和当前画板。'],['FORBIDDEN','此操作没有获得授权。'],['UNAUTHORIZED','请重新登录所选 CLI。'],
      ['PROVIDER_NOT_FOUND','未找到所选 CLI。'],['MISSING_PACK','缺少 FigSmith 原生图标包。']]).get(result?.code);
    throw new CopilotError(502,reason??'FigSmith Copilot 运行失败，请检查本机组件。');
  }
  if(result?.timedOut)throw new CopilotError(504,'等待 Copilot 超时，未应用画板更改。');
  if(result?.exitCode!==0&&!data.dryRun)throw new CopilotError(502,'本机 CLI 执行失败，请检查登录状态、模型和网络。');
  const changes=z.array(documentChange).safeParse(result?.modifiedDocs??[]);
  const current=parse(data.activeDocJson)?.documentId;
  if(result?.provider!==data.provider||!changes.success||changes.data.some(d=>
    parse(d.docJson)?.documentId!==d.documentId||(d.created?data.mode==='animate'||d.documentId===current:
      d.documentId!==current||d.rev<=data.activeDocRev)))
    throw new CopilotError(502,'Copilot 返回的画板信息无效，未应用更改。');
  // Never expose the executable path, argv, subprocess diagnostics or partial edits.
  return {provider:data.provider,privacyTier:data.privacyTier,binaryPath:null,args:[],executed:!data.dryRun,
    exitCode:result.exitCode,timedOut:false,stdout:typeof result.stdout==='string'?result.stdout:'',
    stderr:'',modifiedDocs:data.dryRun?[]:changes.data};
}

let running=false,probes=0;
export async function runCopilot(input,signal=new AbortController().signal){
  if(signal.aborted)throw stopped(signal);
  const compose=input?.op==='pathway';
  const probe=input?.op==='detect';
  if(!probe&&!compose&&input?.op!=='run')throw new CopilotError(400,'不支持的 Copilot 请求。');
  const data=probe||compose?null:prepare(input);
  if(probe?probes>=2:running)throw new CopilotError(429,'FigSmith Copilot 正忙，请稍后重试。');
  if(probe)probes++;else running=true;
  let cwd;
  try{
    cwd=await mkdtemp(join(tmpdir(),'bp-figsmith-'));
    const context={cwd,signal,env:await environment(cwd,data?.privacyTier??privacyTier(input.privacyTier))};
    // This is FigSmith's local, deterministic layout command. It never
    // inspects CLI accounts and has no access to the browser's documents.
    if(compose){
      const {pathwayPlan,symbols}=await import('../shared/pathway.ts');
      const parsed=pathwayPlan.safeParse(input.plan);
      if(!parsed.success)throw new CopilotError(400,'请核对通路节点和连线。');
      const {title,nodes,edges}=parsed.data;
      const request={title,edges,nodes:nodes.map(({symbol,...entry})=>({...entry,
        iconId:symbols[entry.band==='membrane'?'receptor':symbol]}))};
      const result=await execute(context,runner,['pathway'],JSON.stringify(request),30000,2*MiB);
      const doc=parse(result.text);
      if(!doc?.ok||typeof doc.docJson!=='string'){
        const reason={fit:'标注或图标放不下。',route:'连线无法避开其他对象。',asset:'本机图标库缺少素材。',schema:'节点或连线格式无效。'}[doc?.reason];
        throw new CopilotError(422,'FigSmith 通路排版失败。'+(reason||'请检查本机绘图组件。'));
      }
      return {docJson:doc.docJson};
    }
    const report=await detect(context,data?.provider);
    if(probe)return report;
    if(!report.available)throw new CopilotError(503,report.providers[0].blockedReason);
    const result=await execute(context,runner,['run'],JSON.stringify(data),data.timeoutMs+15000,maxInput*2);
    if(signal.aborted)throw stopped(signal);
    return response(result,data);
  }finally{
    if(probe)probes--;else running=false;
    if(cwd)await rm(cwd,{recursive:true,force:true,maxRetries:3});
  }
}

export function copilotBridge(port){
  const host='127.0.0.1:'+port;
  return {name:'figsmith-copilot',configurePreviewServer(server){
    const shutdown=new AbortController();
    server.httpServer.once('close',()=>shutdown.abort());
    server.middlewares.use('/__bp/figsmith/copilot',async(req,res)=>{
      function send(status,data){
        if(res.destroyed)return;
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(data));
      }
      const h=req.headers;
      if(req.url!=='/'||req.method!=='POST'||h.host!==host||req.headersDistinct?.host?.length!==1||h.origin!=='http://'+host||
        h['content-type']!=='application/json'||h['x-bp-action']!=='copilot')return send(403,{error:'拒绝此 Copilot 请求。'});
      if(Number(h['content-length'])>maxInput)return send(413,{error:'画板过大，请缩小后重试。'});
      const client=new AbortController();
      res.once('close',()=>client.abort());
      const chunks=[];
      let size=0;
      try{
        for await(const chunk of req){
          size+=chunk.length;
          if(size>maxInput)return send(413,{error:'画板过大，请缩小后重试。'});
          chunks.push(chunk);
        }
        const body=parse(Buffer.concat(chunks).toString('utf8'));
        send(200,await runCopilot(body,AbortSignal.any([shutdown.signal,client.signal])));
      }catch(error){
        if(error instanceof CopilotError)return send(error.status,{error:error.message});
        send(500,{error:'无法运行 FigSmith Copilot。'});
      }
    });
  }};
}
