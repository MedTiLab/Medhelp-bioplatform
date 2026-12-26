// Read the release's allow-list lazily. No asset path comes from the browser.
import { createReadStream, existsSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import path from 'node:path';

const unpack = promisify(gunzip);
const limit = 64*1024*1024;
const base = path.resolve(import.meta.dirname, '../..');
export const sourceLibrary = root => path.join(root,'reference/medical-illustration-library');
export const packageLibrary = root => path.join(root,'web/licenses/figsmith-medical');
const archive = path.join(base,'library/images.pack');
const packaged = existsSync(path.join(base,'web'));
const library = packaged ? packageLibrary(base) : sourceLibrary(base);
const formats = {svg:'image/svg+xml', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp'};
// Never coerce e.g. a ShareAlike license into the distinct non-SA variant.
const licenses = new Set(['CC-BY-4.0', 'CC-BY-3.0', 'CC0-1.0', 'MIT', 'BSD-3-Clause']);
const validId = /^[A-Za-z0-9_.-]{1,100}$/;
const source = '医学科研绘图素材库 2026.10.20-ccby · Medical Illustration Asset Library contributors · https://github.com/jerryyao46-ux/medical-research-illustration-library · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/';
const size = 12;
// Both the application and its packager use the same release allow-list.
export async function* permittedAssets(directory) {
  const manifest = path.join(directory, 'licenses/assets_redistribution_manifest.jsonl');
  const lines = createInterface({input:createReadStream(manifest),crlfDelay:Infinity});
  for await(const line of lines) {
    const entry = JSON.parse(line);
    const {id, local_path:file, effective_license:license} = entry;
    if (entry.library !== 'medical' || entry.redistribution_status !== 'allow' || entry.public_bundle_candidate!==true
      || !validId.test(id) || !licenses.has(license) || !/^01_(原始)?素材\//.test(file)
      || file.split('/').some(part=>!part || part.startsWith('.'))) continue;
    const format = path.extname(file).slice(1).toLowerCase();
    if (!Object.hasOwn(formats,format)) continue;
    yield entry;
  }
}
async function loadIndex() {
  const rows = new Map(), notices = new Map();
  for await(const entry of permittedAssets(library)) {
    const {id, title, author, source:provider, source_url, attribution, sha256,
      local_path:file, effective_license:license, license_url, offset, length} = entry;
    const format = path.extname(file).slice(1).toLowerCase();
    if ((license === 'MIT' || license === 'BSD-3-Clause') && !notices.has(license)) {
      notices.set(license, await readFile(path.join(library, 'licenses/notices/Bioicons_'+license+'_LICENSE.txt'),'utf8'));
    }
    const notice = [attribution, license_url, notices.get(license), source, id].filter(Boolean).join(' · ');
    const mutations = [entry.modifications].flat().filter(Boolean).map(String);
    const info = {id,title,author,provider,source_url,license,format,sha256,notice,mutations};
    rows.set(id,{file,info,offset,length,search:[id,title,provider,author,file,attribution].join(' ').toLowerCase()});
  }
  return rows;
}
function search(rows, params) {
  const words=(params.get('q')??'').trim().toLowerCase().slice(0,120).split(/\s+/).slice(0,8);
  const zero=params.get('zero')==='1', page=Math.max(0,Number.parseInt(params.get('page')??'0',10)||0);
  const results=[];
  for (const {search,info} of rows.values()) {
    if(zero && info.license!=='CC0-1.0')continue;
    if(words.every(w=>search.includes(w)))results.push(info);
  }
  return {total:results.length,page,pages:Math.ceil(results.length/size),items:results.slice(page*size,(page+1)*size)};
}

export async function originalImage(directory,relative,sha256) {
  const root=await realpath(path.join(directory,'医学科研绘图素材库'));
  const file=await realpath(path.join(root,relative));
  if (!file.startsWith(root+path.sep+'01_')) return;
  const info=await stat(file);
  if (!info.isFile() || info.size>limit) return;
  const bytes=await readFile(file);
  if(createHash('sha256').update(bytes).digest('hex')!==sha256)return;
  return bytes;
}
async function image(row) {
  if (!packaged) return originalImage(library,row.file,row.info.sha256);
  // Individual gzip members keep lookups cheap. The archive stays outside the web root.
  const {offset,length}=row;
  if (!Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(length) || length<=0 || length>limit+65536) return;
  const data=await buffer(createReadStream(archive,{start:offset,end:offset+length-1}));
  if (data.length!==length) return;
  const bytes=await unpack(data,{maxOutputLength:limit});
  if (createHash('sha256').update(bytes).digest('hex')===row.info.sha256) return bytes;
}
export function libraryPlugin(port) {
  let records;
  const host='127.0.0.1:'+port;
  return {name:'bioplatform-medical-library',configurePreviewServer(server) {
    server.middlewares.use('/__bp/library',async (req,res)=>{
      function send(status,data,mime) {
        res.writeHead(status,{
          'Cache-Control':'no-store','Content-Type':mime ?? 'application/json; charset=utf-8',
          'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
          'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        });
        res.end(mime?data:JSON.stringify(data));
      }
      const site=req.headers['sec-fetch-site'];
      if(req.method!=='GET' || req.headers.host!==host || (site && site!=='same-origin')
        || (req.headers.origin && req.headers.origin!=='http://'+host)) return send(403,{});
      const url=new URL(req.url,'http://'+host);
      const key=url.pathname.match(/^\/asset\/([A-Za-z0-9_.-]{1,100})$/)?.[1];
      if (!key && url.pathname!=='/search') return send(404,{});
      try {
        records ??= loadIndex().catch(e=>{records=undefined; throw e;});
        const rows=await records;
        if (!key) return send(200,search(rows,url.searchParams));
        const row=rows.get(key);
        if (!row) return send(404,{});
        const bytes=await image(row);
        if (!bytes) return send(409,{});
        return send(200,bytes,formats[row.info.format]);
      } catch {return send(503,{});}
    });
  }};
}
