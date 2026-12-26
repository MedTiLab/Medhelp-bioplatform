import {readFileSync} from 'node:fs';
import {join} from 'node:path';

export const devRevisionPath='/__bp/dev-revision';

function reloadScript(revision) {
  const initial=JSON.stringify(revision).replaceAll('<','\\u003c');
  return `<script>
if (window === window.top) {
  const revision = ${initial};
  async function checkForBuild() {
    try {
      const response = await fetch('${devRevisionPath}', {cache: 'no-store', signal: AbortSignal.timeout(3000)});
      if (response.ok && (await response.text()) !== revision) {
        window.location.reload();
        return;
      }
    } catch {
      // The local server may be restarting.
    }
    setTimeout(checkForBuild, 750);
  }
  setTimeout(checkForBuild, 750);
}
</script>`;
}

export function liveReload(session,root,tools) {
  const pages=new Map([['/','index.html'],['/index.html','index.html']]);
  for(const tool of Object.keys(tools)) {
    pages.set(`/${tool}/`,`${tool}/index.html`);
    pages.set(`/${tool}/index.html`,`${tool}/index.html`);
  }
  return {name:'bioplatform-live-reload',configurePreviewServer(server) {
    server.middlewares.use((req,res,next)=>{
      if(req.method!=='GET' && req.method!=='HEAD') return next();
      const url=req.url.split('?')[0], page=pages.get(url);
      if(!page && url!==devRevisionPath) return next();
      const revision=readFileSync(join(session,'revision'),'utf8');
      const body=page
        ? readFileSync(join(root,page),'utf8').replace(/<\/body>/i,closing=>reloadScript(revision)+closing)
        : revision;
      res.writeHead(200,{
        ...server.config.preview.headers,
        'Cache-Control':'no-store',
        'Content-Type':page ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
      });
      res.end(req.method==='HEAD' ? undefined : body);
    });
  }};
}
