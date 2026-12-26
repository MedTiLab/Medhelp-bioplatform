// Child process only. Load the unmodified, pinned source with Node's TS
// support. The upstream stdio functions don't start the optional CLI WS sync.
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const source=process.argv[2];
const packages={
  sigcurve:{'@sigcurve/stat-core':'stat-core/src/index.ts','@sigcurve/stat-core/schema':'stat-core/src/schema/index.ts','@sigcurve/stat-data':'stat-data/src/index.ts'},
  pixelogy:{'@pixelogy/data':'pixelogy-data/src/index.ts'},
};
if(!Object.hasOwn(packages,source))throw Error('未知的本机服务。');
const root=resolve(import.meta.dirname,'../..');
const base=pathToFileURL(resolve(root,'reference',source,'packages')+'/');
const vendor=pathToFileURL(resolve(root,'vendor/packages',source,'package.json'));
const aliases=packages[source];

registerHooks({
  resolve(specifier,context,next){
    if(context.parentURL?.startsWith(base.href)){
      if(Object.hasOwn(aliases,specifier))return next(new URL(aliases[specifier],base).href,context);
      if(specifier.startsWith('.')&&specifier.endsWith('.js')){
        const url=new URL(specifier.slice(0,-3)+'.ts',context.parentURL);
        if(existsSync(url))return next(url.href,context);
      }
      if(specifier==='fflate'||specifier==='zod')return next(specifier,{...context,parentURL:vendor.href});
    }
    return next(specifier,context);
  }
});

const workspaceRoot=process.cwd();
if(source==='sigcurve'){
  const {startStdioMcpServer}=await import(new URL('mcp-server/src/server.ts',base));
  startStdioMcpServer({workspaceRoot,preloadStarterFixture:false});
}else{
  const {startMcpStdioServer}=await import(new URL('mcp-server/src/stdio.ts',base));
  startMcpStdioServer({workspaceRoot,pixelogyHomeDir:workspaceRoot,privacyTier:'airgapped_local_only'});
}
