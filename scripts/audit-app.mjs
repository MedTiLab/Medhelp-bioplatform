// Static inventory supplements the browser tests. Keys built at runtime are not covered.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { TOOLS } from '../app/shared/tools.ts';
import installed from '../app/shared/installed.json' with {type:'json'};
const root=path.resolve(import.meta.dirname,'..');
const out=path.join(root,'dist/app');
const reportDir=path.join(root,'test-results/checks');
fs.mkdirSync(reportDir,{recursive:true});
const licensePage=fs.readFileSync(path.join(out,'licenses/index.html'),'utf8');
for (const [file,original] of [['LICENSE.txt','LICENSE'],['THIRD_PARTY_NOTICES.txt','THIRD_PARTY_NOTICES.md']]){
  assert(licensePage.includes('href="'+file+'"'));
  assert.deepEqual(fs.readFileSync(path.join(out,'licenses',file)),fs.readFileSync(path.join(root,original)));
}
const storage={},owners=new Map();
assert.deepEqual(TOOLS.map(x=>x.id).sort(),Object.keys(installed).sort());
const dirs=folder=>fs.readdirSync(folder,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort();
assert.deepEqual(dirs(out),[...Object.keys(installed),'assets','licenses'].sort(),'网页目录与工具清单不一致');
assert.deepEqual(dirs(path.join(out,'licenses')),Object.keys(installed).sort(),'许可目录与工具清单不一致');
for(const {id,ready} of TOOLS){
  const dir=path.join(out,id);
  assert(ready && fs.statSync(path.join(dir,'index.html')).size>0,id);
  assert(licensePage.includes('href="'+id+'/'),id+' 缺少许可入口');
  const notices=fs.readdirSync(path.join(out,'licenses',id));
  assert(notices.some(name=>/^(licen[cs]e|copying)/i.test(name)&&fs.statSync(path.join(out,'licenses',id,name)).size>0),id);
  const keys=new Set();
  for(const file of fs.readdirSync(dir,{recursive:true})){
    if(!/\.(?:[cm]?js|html)$/.test(file)) continue;
    if(!fs.statSync(path.join(dir,file)).isFile())continue;
    const code=fs.readFileSync(path.join(dir,file),'utf8');
    for(const [,kind,k] of code.matchAll(/(localStorage|sessionStorage|indexedDB|caches)\s*\.\s*(?:getItem|setItem|removeItem|open|delete)\(\s*['"`]([\w.:-]{1,100})['"`]\s*[,)]/g)){
      if(k.startsWith('bioplatform:')) continue;
      const name=kind+'.'+k;
      keys.add(name);
      if(!owners.has(name))owners.set(name,id);
      assert.equal(owners.get(name),id,'存储键重名 '+name+' '+owners.get(name)+' '+id);
    }
  }
  storage[id]=[...keys].sort();
}
fs.writeFileSync(path.join(reportDir,'storage.json'),JSON.stringify(storage,null,2)+'\n');
console.log(TOOLS.length,'个工具入口和许可文件通过检查，直接调用的存储键未发现跨工具重名。');
