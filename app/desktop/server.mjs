// The desktop bundle contains the built web tree and the same local services
// as the preview. It does not ship Vite or a filesystem browsing endpoint.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createReadStream} from 'node:fs';
import {realpath,stat} from 'node:fs/promises';
import {extname,join,relative,resolve,sep} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {serveOptions} from '../preview.mjs';

const loopback='127.0.0.1';
const health=JSON.stringify({app:'medhelp-bioplatform',ready:true,version:1});
const mime=new Map(Object.entries({
  html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',
  js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',
  json:'application/json',map:'application/json',webmanifest:'application/manifest+json',
  wasm:'application/wasm',pdf:'application/pdf',zip:'application/zip',
  txt:'text/plain; charset=utf-8',license:'text/plain; charset=utf-8',md:'text/markdown; charset=utf-8',
  csv:'text/csv; charset=utf-8',tsv:'text/tab-separated-values; charset=utf-8',
  svg:'image/svg+xml',png:'image/png',ico:'image/x-icon',gif:'image/gif',
  jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',tif:'image/tiff',tiff:'image/tiff',
  woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',
  mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',wav:'audio/wav',
}));

function end(res,status,headers={}) {
  res.writeHead(status,{'Cache-Control':'no-store',...headers});
  res.end();
}

// A single inclusive byte range, including open-ended and suffix forms.
function byteRange(value,size) {
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match || !size || !(match[1] || match[2])) return null;
  const start=match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
  const last=match[1] && match[2] ? Math.min(size-1,Number(match[2])) : size-1;
  return start<=last ? {start,end:last} : null;
}

async function locate(root,file) {
  const path=await realpath(file);
  // Also check the canonical path. A symlink in a staged app cannot expose
  // files elsewhere in Resources (server code, credentials or project data).
  if (relative(root,path).split(sep).some(part=>part.startsWith('.'))) return null;
  return {path,info:await stat(path)};
}

async function serveFile(req,res,root,pathname,rawPath) {
  if (req.method!=='GET' && req.method!=='HEAD') return end(res,405,{Allow:'GET, HEAD'});
  const file=await locate(root,join(root,pathname));
  if (!file) return end(res,404);
  let entry=file;
  if (file.info.isDirectory()) {
    if (!rawPath.endsWith('/')) return end(res,308,{Location:rawPath+'/'+req.url.slice(rawPath.length)});
    entry=await locate(root,join(file.path,'index.html'));
  } else if (rawPath.endsWith('/')) return end(res,404);
  if (!entry?.info.isFile()) return end(res,404);
  const {path,info:{size,mtime}}=entry;
  res.setHeader('Accept-Ranges','bytes');
  const requested=req.headers.range;
  const range=requested===undefined ? undefined : byteRange(requested,size);
  if (range===null) return end(res,416,{'Content-Range':'bytes */'+size});
  if (range) res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${size}`);
  res.writeHead(range?206:200,{
    'Content-Type':mime.get(extname(path).slice(1).toLowerCase()) ?? 'application/octet-stream',
    'Content-Length':range ? range.end-range.start+1 : size,
    'Cache-Control':'no-cache','Last-Modified':mtime.toUTCString(),
  });
  if (req.method==='HEAD' || !size) return res.end();
  await pipeline(createReadStream(path,range),res);
}

// Adapter for the two Connect forms used by preview.mjs. Mount paths are
// removed while the handler runs and restored on next(), including queries.
function routes(plugins,httpServer) {
  const stack=[];
  const middlewares={use(prefix,handler) {
    if (typeof prefix==='function') stack.push({prefix:'',handler:prefix});
    else stack.push({prefix,handler});
  }};
  for (const plugin of plugins) plugin.configurePreviewServer({httpServer,middlewares});
  return (req,res,rawPath,serve)=>{
    let index=0;
    const next=err=>{
      if (err) throw err;
      while (index<stack.length) {
        const {prefix,handler}=stack[index++];
        if (prefix && rawPath!==prefix && !rawPath.startsWith(prefix+'/')) continue;
        const original=req.url;
        const rest=original.slice(prefix.length);
        req.url=rest.startsWith('/')?rest:'/'+rest;
        return handler(req,res,error=>{req.url=original;return next(error);});
      }
      return serve();
    };
    return next();
  };
}

export async function startServer({port,target}) {
  if (!Number.isInteger(port) || port<0 || port>65535) throw new RangeError('无效的本机端口。');
  const root=await realpath(target);
  if (!(await locate(root,join(root,'index.html')))?.info.isFile()) throw new Error('找不到应用首页。');
  const server=createServer();
  server.listen(port,loopback);
  await once(server,'listening');
  const actual=server.address().port, host=loopback+':'+actual;
  try {
    const {plugins,preview}=serveOptions(actual,root);
    const dispatch=routes(plugins,server);
    server.on('request',async(req,res)=>{
      try {
        for (const [name,value] of Object.entries(preview.headers)) res.setHeader(name,value);
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','same-origin');
        const {origin,'sec-fetch-site':site}=req.headers;
        if (req.headers.host!==host || req.headersDistinct.host?.length!==1 ||
            (origin!==undefined && origin!=='http://'+host) ||
            (site!==undefined && site!=='same-origin' && site!=='none')) return end(res,403);
        const rawPath=req.url.split('?',1)[0];
        if (!rawPath.startsWith('/') || rawPath.includes('//') || /%2f/i.test(rawPath)) return end(res,400);
        let path;
        try { path=decodeURIComponent(rawPath); } catch { return end(res,400); }
        if (/[\\\x00-\x1f\x7f]/.test(path) || path.split('/').some(part=>part.startsWith('.')))
          return end(res,404);
        if (rawPath==='/__bp/health') {
          if (req.method!=='GET' && req.method!=='HEAD') return end(res,405,{Allow:'GET, HEAD'});
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Content-Length':Buffer.byteLength(health)});
          return res.end(req.method==='GET'?health:undefined);
        }
        await dispatch(req,res,rawPath,()=>serveFile(req,res,root,path,rawPath));
      } catch (error) {
        if (res.destroyed || res.writableEnded) return;
        if (res.headersSent) return res.destroy();
        end(res,['ENOENT','ENOTDIR','ELOOP','EACCES','ENAMETOOLONG'].includes(error.code)?404:500);
      }
    });
    return server;
  } catch (error) {
    server.close();
    throw error;
  }
}

if (import.meta.main) {
  const target=process.env.BP_WEB_ROOT || resolve(import.meta.dirname,'../../web');
  const server=await startServer({port:Number(process.env.PORT || 5281),target});
  const stop=()=>{server.close();server.closeAllConnections();};
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  if (process.connected) process.once('disconnect',stop);
  console.log(JSON.stringify({ready:true,port:server.address().port}));
}
