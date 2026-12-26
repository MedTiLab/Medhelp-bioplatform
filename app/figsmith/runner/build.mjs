// Build just the pinned desktop Copilot and MCP bridge. No Tauri build,
// user-level CLI installation, provider invocation or network access.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants,copyFileSync,mkdirSync,readFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';

const root=resolve(import.meta.dirname,'../../..');
const target=join(root,'.cache','figsmith-cli');
const packs=join(root,'reference','figsmith','corpus','packs');
const pack='pack-core-hero.fspack', index='packs-index.json';
const expected=JSON.parse(readFileSync(join(packs,index),'utf8')).packs.find(p=>p.filename===pack);
const actual=createHash('sha256').update(readFileSync(join(packs,pack))).digest('hex');
if(actual!==expected?.sha256)throw Error('FigSmith 图标包和索引不匹配。');

const build=spawnSync('cargo',[
  'build','--offline','--locked','--release','-j','4',
  '--manifest-path',join(import.meta.dirname,'Cargo.toml'),'--target-dir',target
],{cwd:root,stdio:'inherit'});
if(build.error)throw build.error;
if(build.status!==0)process.exit(build.status??1);

// Keep the catalog beside the executable, separate from the user's own
// ~/.figsmith. Copy-on-write where available. Publish the executable last.
function publish(input,output){
  const staging=output+'.'+process.pid+'.tmp';
  copyFileSync(input,staging,constants.COPYFILE_FICLONE|constants.COPYFILE_EXCL);
  renameSync(staging,output);
}
mkdirSync(join(target,'packs'),{recursive:true});
for(const item of [index,pack])publish(join(packs,item),join(target,'packs',item));
const binary=process.platform==='win32'?'copilot-runner.exe':'copilot-runner';
publish(join(target,'release',binary),join(target,binary));
console.log('已生成 '+join(target,binary)+'，图标包 '+expected.icon_count+' 项。');
