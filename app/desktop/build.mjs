// Offline packaging on the build Mac. Only copy explicitly listed runtime files.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,cpSync,mkdirSync,writeFileSync,readFileSync,readdirSync,renameSync,rmSync,chmodSync,mkdtempSync,copyFileSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {homedir} from 'node:os';
import {packLibrary} from './library.mjs';
import {packRuntime} from './runtime.mjs';
import installed from '../shared/installed.json' with {type:'json'};

const root=resolve(import.meta.dirname,'../..'), name='Medhelp-bioplatform';
const version=JSON.parse(readFileSync(join(root,'package.json'))).version;
const output=resolve(process.argv[2]||join(root,'release'));
const dest=join(output,name+'.app');
if(process.arch!=='arm64'||process.platform!=='darwin'||process.versions.node.split('.')[0]!=='24')
  throw Error('当前构建需要 macOS Apple Silicon 与 Node 24。');
if(existsSync(dest))throw Error('为保留已有版本，请选择新的输出目录。');
const electron='electron-v42.11.18-darwin-arm64.zip';
const cache=join(homedir(),'Library/Caches/electron');
const archive=process.env.BP_ELECTRON_ZIP||[cache,...readdirSync(cache).map(dir=>join(cache,dir))]
  .map(dir=>join(dir,electron)).find(file=>existsSync(file));
if(!archive||createHash('sha256').update(readFileSync(archive)).digest('hex')!=='07bb5205c7e6c94cc1b254e0f71b9f924add59307cfe20efd5dac8e50a1a360e')
  throw Error('未找到已核对的本机 Electron 42.11.18 发行包。请检查 BP_ELECTRON_ZIP。');
const pages=Object.keys(installed), source=join(root,'dist/app');
if(pages.length!==13||pages.some(id=>!existsSync(join(source,id,'index.html'))))throw Error('请先构建 13 个正式页面。');
const run=(exe,...args)=>execFileSync(exe,args,{stdio:['ignore','ignore','inherit']});
mkdirSync(output,{recursive:true});
const stage=mkdtempSync(join(dirname(dest),'.bp-build-'));
const app=join(stage,name+'.app'),contents=join(app,'Contents'),res=join(contents,'Resources');
function plist(key,value){
  run('/usr/bin/plutil','-replace',key,'-string',value,join(contents,'Info.plist'));
}
function copy(from,to){
  mkdirSync(dirname(to),{recursive:true});
  copyFileSync(from,to);
}
function icon(){
  const iconset=join(stage,'brand.iconset');
  mkdirSync(iconset);
  for(const dim of [16,32,128,256,512])for(const scale of [1,2]){
    const size=String(dim*scale);
    run('/usr/bin/sips','-z',size,size,join(root,'app/frame/public/medhelp.png'),'--out',
      join(iconset,'icon_'+dim+'x'+dim+(scale===2?'@2x':'')+'.png'));
  }
  run('/usr/bin/iconutil','-c','icns','-o',join(res,'medhelp.icns'),iconset);
  plist('CFBundleIconFile','medhelp.icns');
}
try {
  run('/usr/bin/ditto','-x','-k','--noextattr',archive,stage);
  renameSync(join(stage,'Electron.app'),app);
  renameSync(join(contents,'MacOS/Electron'),join(contents,'MacOS',name));
  rmSync(join(res,'default_app.asar'),{force:true});
  rmSync(join(res,'electron.icns'),{force:true});
  for(const [key,value] of Object.entries({
    CFBundleName:name,CFBundleDisplayName:name,CFBundleExecutable:name,CFBundleIdentifier:'local.medhelp.bioplatform',
    CFBundleShortVersionString:version,CFBundleVersion:version
  }))plist(key,value);
  icon();
  copy(join(stage,'LICENSE'),join(res,'licenses/Electron-LICENSE'));
  copy(join(stage,'LICENSES.chromium.html'),join(res,'licenses/LICENSES.chromium.html'));
  copy(process.execPath,join(contents,'Helpers/node'));
  chmodSync(join(contents,'Helpers/node'),0o755);
  copy(join(dirname(process.execPath),'../LICENSE'),join(res,'licenses/Node-LICENSE'));
  for(const file of ['copilot-runner','packs/packs-index.json','packs/pack-core-hero.fspack']){
    const rel=join('.cache','figsmith-cli',file);
    copy(join(root,rel),join(res,rel));
  }
  const runtime=['desktop/main.cjs','desktop/server.mjs','preview.mjs',
    'figsmith/library.mjs','figsmith/copilot.mjs','shared/installed.json','shared/tools.ts',
    'shared/workflows.ts','shared/pi.ts','shared/diagram.ts','shared/pathway.ts','shared/scope.ts','pi/agent.mjs','pi/index.mjs','pi/providers.mjs',
    'pi/transport.mjs','pi/catalog.mjs','shared/editorMethods.ts','figsmith/commands.ts',
    'flowcyto/operationSchemas.ts','pixelogy/operationSchemas.ts','sigcurve/operationSchemas.ts','sigcurve/plotMethods.ts',
    'biosketcher/operationSchemas.ts','biosketcher/draw.ts','biosketcher/editMethod.ts','mcp/bridge.mjs','mcp/config.mjs'];
  for(const file of runtime)copy(join(root,'app',file),join(res,'app',file));
  writeFileSync(join(res,'app/package.json'),JSON.stringify({name:'medhelp-bioplatform',productName:name,
    version,private:true,type:'module',main:'desktop/main.cjs'}));
  for(const part of [...pages,'index.html','assets','licenses','medhelp.png','medhelp-favicon.png']){
    cpSync(join(source,part),join(res,'web',part),{recursive:true,filter:file=>
      !basename(file).startsWith('.')&&!file.endsWith('.map')&&basename(file)!=='node_modules'});
  }
  const modules=await packRuntime(root,res);
  const library=await packLibrary(root,res);
  console.log({version,modules,library});
  writeFileSync(join(res,'release.json'),JSON.stringify({version,pages,electron,modules,library},null,2)+'\n');
  run('/usr/bin/codesign','--force','--deep','--sign','-','--timestamp=none',app);
  run('/usr/bin/codesign','--verify','--deep','--strict',app);
  if(existsSync(dest))throw Error('输出目录已有同名应用。');
  renameSync(app,dest);
  console.log('已生成 '+dest);
} finally {
  rmSync(stage,{recursive:true,force:true});
}
