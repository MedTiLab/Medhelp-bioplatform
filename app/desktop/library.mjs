import {mkdir, open, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {gzip} from 'node:zlib';
import {originalImage, packageLibrary, permittedAssets, sourceLibrary} from '../figsmith/library.mjs';

const compress=promisify(gzip);
const manifest='licenses/assets_redistribution_manifest.jsonl';
// Explicit columns keep the attribution and modification history without audit
// evidence paths, private additions, local backups or other release contents.
const fields=[
  'library','id','title','source','source_url','author','local_path','sha256','effective_license',
  'license_url','attribution','modifications','additional_notes','obligations','redistribution_status','public_bundle_candidate',
];

async function writeNotices(source,directory,licenses,count) {
  const names=['LICENSE','LICENSE_SCOPE.md','ATTRIBUTION.md',
    ...[...licenses].sort().map(license=>'licenses/notices/Bioicons_'+license+'_LICENSE.txt')];
  await mkdir(join(directory,'licenses/notices'),{recursive:true});
  for (const file of names) {
    await writeFile(join(directory,file),await readFile(join(source,file)));
  }
  const html=`<section id="figsmith-medical"><h2>组图 · 医学科研绘图素材库 2026.10.20-ccby</h2>
<p>Medical Illustration Asset Library contributors ·
<a href="https://github.com/jerryyao46-ux/medical-research-illustration-library">原项目</a> ·
<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a><br>
本应用筛选并无损压缩了 ${count} 张平面素材，精简了检索清单。每张素材沿用各自的作者、许可和修改记录。使用时请核对署名要求。</p>
<a href="figsmith-medical/${manifest}" download>逐项来源与署名清单</a>　
${names.map(name=>`<a href="figsmith-medical/${name}">${name.split('/').at(-1)}</a>`).join('　')}</section>`;
  const index=join(directory,'../index.html');
  const page=await readFile(index,'utf8').catch(error=>{
    if (error.code!=='ENOENT') throw error;
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>开源许可</title></html>';
  });
  await writeFile(index,page.replace(/<\/html>\s*$/i,'')+html+'</html>');
}

/** Pack into a fresh Contents/Resources directory, after copying dist/app to web. */
export async function packLibrary(root,target) {
  const source=sourceLibrary(root), directory=packageLibrary(target);
  await mkdir(join(target,'library'),{recursive:true});
  const archive=await open(join(target,'library/images.pack'),'wx');
  const assets=new Map(), locations=new Map(), licenses=new Set();
  let offset=0;
  // Bound the number of simultaneously decoded images. Keep the original order
  // for search results and allow identical files to have distinct credit records.
  const batch=[];
  async function flush(){
    const parts=await Promise.all(batch.map(async entry=>{
      const bytes=await originalImage(source,entry.local_path,entry.sha256);
      if (!bytes?.length) throw Error('素材缺失或校验失败 '+entry.id);
      return locations.has(entry.sha256)?null:compress(bytes,{level:4});
    }));
    for (const [i,entry] of batch.entries()) {
      if (assets.has(entry.id)) throw Error('素材编号重复 '+entry.id);
      if (!locations.has(entry.sha256)) {
        const part=parts[i];
        await archive.writeFile(part);
        locations.set(entry.sha256,{offset,length:part.length});
        offset+=part.length;
      }
      const record=Object.fromEntries(fields.map(key=>[key,entry[key]]));
      assets.set(entry.id,JSON.stringify({...record,...locations.get(entry.sha256)}));
      licenses.add(entry.effective_license);
    }
    batch.length=0;
  }
  try {
    for await (const entry of permittedAssets(source)) {
      batch.push(entry);
      if(batch.length===4) await flush();
    }
    await flush();
  } finally { await archive.close(); }
  if (!assets.size) throw Error('医学素材清单为空。');
  await writeNotices(source,directory,licenses,assets.size);
  await writeFile(join(directory,manifest),[...assets.values()].join('\n')+'\n');
  return {count:assets.size,unique:locations.size,bytes:offset};
}
