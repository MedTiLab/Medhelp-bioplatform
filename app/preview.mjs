import { piBridge, pageBridge } from './pi/index.mjs';
import { RETIRED } from './shared/tools.ts';
import {copilotBridge} from './figsmith/copilot.mjs';
import { libraryPlugin } from './figsmith/library.mjs';

const retired = new Set(RETIRED.map(t=>t.id));
const routes = {name:'bioplatform-routes',configurePreviewServer(server) {
  server.middlewares.use((req,res,next)=>{
    try {
      const path = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      if (!retired.has(path.split('/').filter(Boolean)[0]?.toLowerCase())) return next();
    } catch { /* reject malformed URLs */ }
    res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'});
    res.end('这个工具已移除。');
  });
}};

export function serveOptions(port,target) {
  const app=import.meta.dirname;
  return { plugins:[routes,pageBridge(port),piBridge(port),copilotBridge(port),libraryPlugin(port)], configFile: false, root: app, logLevel: 'warn', build: { outDir: target }, preview: { host: '127.0.0.1', port, strictPort: true, headers:{
    'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
    'Content-Security-Policy': "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; font-src 'self' data: blob:; style-src 'self' 'unsafe-inline' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
  } } };
}
