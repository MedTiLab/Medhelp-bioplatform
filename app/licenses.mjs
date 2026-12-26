import fs from 'node:fs';
import path from 'node:path';
import { TOOLS } from './shared/tools.ts';
export function licenses(tool,out) {
  const dir=path.join(out,'licenses'), dest=path.join(dir,tool.id);
  fs.mkdirSync(dest,{recursive:true});
  const projectFiles={'LICENSE.txt':'LICENSE','THIRD_PARTY_NOTICES.txt':'THIRD_PARTY_NOTICES.md'};
  for (const [file,source] of Object.entries(projectFiles))
    fs.copyFileSync(path.join(import.meta.dirname,'..',source),path.join(dir,file));
  const names=fs.readdirSync(tool.source).filter(n=>/^(licen[sc]e|notice|third[-_]party(?:_notices)?|copying)(\.|$)/i.test(n));
  for(const rel of ['assets/fonts','apps/web/public/fonts','vendor']) {
    const base=path.join(tool.source,rel);
    if(fs.existsSync(base)) for(const name of fs.readdirSync(base,{recursive:true}))
      if(/(OFL\.txt|LICEN[SC]E(?:\.txt)?|NOTICE)$/i.test(name)) names.push(path.join(rel,name));
  }
  for (const name of names) {
    const file=path.join(tool.source,name);
    if(fs.statSync(file).isFile()) fs.copyFileSync(file,path.join(dest,name.replaceAll('/','-')));
  }
  for(const [name,src] of Object.entries(tool.notices ?? {})) fs.copyFileSync(src,path.join(dest,name));
  if(!fs.readdirSync(dest).some(n=>/^licen[sc]e|^copying/i.test(n))) throw new Error(tool.id+' 缺少许可文件');
  const list=TOOLS.filter(t=>fs.existsSync(path.join(dir,t.id))).map(t=>{
    const links=fs.readdirSync(path.join(dir,t.id)).map(n=>`<a href="${t.id}/${encodeURIComponent(n)}">${n.replaceAll('&','&amp;').replaceAll('<','&lt;')}</a>`);
    return `<h2>${t.name} · ${t.app}</h2>${links.join('　')}`;
  });
  fs.writeFileSync(path.join(dir,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>开源许可 · Medhelp-bioplatform</title><style>body{font:15px/1.8 system-ui;color-scheme:light dark;background:Canvas;color:CanvasText;max-width:760px;margin:5vh auto;padding:20px}h2{font-size:16px;margin:24px 0 2px}a{color:LinkText}</style><h1>开源许可</h1><h2>Medhelp-bioplatform</h2><p><a href="LICENSE.txt">平台代码 · MIT 许可</a>　<a href="THIRD_PARTY_NOTICES.txt">第三方许可与署名</a></p><p>各工具、字体、图片和素材保留各自的许可。</p>${list.join('')}</html>`);
}
