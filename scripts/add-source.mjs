// Only the verified directory is published in reference/. ZIPs stay outside it.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';

const root = path.dirname(import.meta.dirname);
const [repo, commit, id, localZip] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some(s=>s.startsWith('.')) || !/^[a-f\d]{40}$/.test(commit))
  throw new Error('用法：node scripts/add-source.mjs owner/repo 40位提交号 [小写工具编号] [本地 ZIP 路径]');
const name = repo.split('/')[1];
const lock = path.join(root,'sources.lock.json');
const readLock = () => JSON.parse(fs.readFileSync(lock,'utf8'));
const folder = id ?? readLock()[name]?.folder ?? name.toLowerCase();
if (!/^[a-z][a-z0-9-]*$/.test(folder) || folder==='medical-illustration-library')
  throw new Error('请指定有效的小写工具编号');
const dest = path.join(root,'reference',folder);
if (fs.existsSync(dest)) throw new Error('请先核对并归档旧目录 '+dest);

// Concurrent imports serialize only the registry update.
async function publish(stage, meta) {
  let guard;
  for(let i=0;i<100;i++){
    try {guard=fs.openSync(lock+'.busy','wx');break;}
    catch(e){if(e.code!=='EEXIST') throw e;await sleep(50);}
  }
  if(guard===undefined) throw new Error('锁文件正被其他进程使用');
  try {
    const entries = readLock(), old = entries[name];
    if (fs.existsSync(dest) || Object.entries(entries).some(([key,v])=>key!==name && v.folder===folder))
      throw new Error('目录已存在或编号已登记 '+folder);
    if (old && (old.repo!==repo || old.folder!==folder || old.license!==meta.license))
      throw new Error('上游、目录或许可证变化，请先核对旧记录');
    if (old?.commit===commit && (old.archiveSha256!==meta.archiveSha256 || old.tree!==meta.tree))
      throw new Error('同一提交的校验值发生变化');
    entries[name]={...old,folder,repo,commit,...meta};
    if(old?.commit!==commit)delete entries[name].version;
    const next = path.join(path.dirname(stage),'sources.lock.json');
    fs.writeFileSync(next,JSON.stringify(entries,null,2)+'\n');
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.renameSync(stage,dest);
    try {fs.renameSync(next,lock);}
    catch(e){fs.renameSync(dest,stage);throw e;}
  } finally {fs.closeSync(guard);fs.unlinkSync(lock+'.busy');}
}

const cache = path.join(root,'.cache');
fs.mkdirSync(cache,{recursive:true});
const temp = fs.mkdtempSync(path.join(cache,'source-'));
try {
  const archive = localZip ? path.resolve(localZip) : path.join(temp,'source.zip');
  if (!localZip) execFileSync('curl',['--fail','--silent','--show-error','--location','--proto','=https','--retry','2','--max-time','240','-o',archive,'https://codeload.github.com/'+repo+'/zip/'+commit],{stdio:'inherit'});
  const stage = path.join(temp,'source');
  const meta = JSON.parse(execFileSync('python3', [
    path.join(import.meta.dirname,'unpack.py'),'--extract',archive,commit,stage
  ],{encoding:'utf8'}));
  await publish(stage,meta);
  console.log(repo,commit,meta.license,dest);
} finally {fs.rmSync(temp,{recursive:true,force:true});}
