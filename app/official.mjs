import fs from 'node:fs';
import path from 'node:path';
const app=import.meta.dirname;
export function own(id,source,options={}) {
  return {id,source,kind:'own-build',bridge:path.join(app,id,'bridge.ts'),deps:path.join(app,'../vendor/packages',id,'node_modules'),...options};
}
export function change(root,file,find,put){
  const full=path.join(root,file),code=fs.readFileSync(full,'utf8');
  const count=code.match(new RegExp(find.source,find.flags.replace('g','')+'g'))?.length;
  if(count!==1) throw new Error(file+' 匹配到 '+(count||0)+' 处：'+find);
  fs.writeFileSync(full,code.replace(find,put));
}
