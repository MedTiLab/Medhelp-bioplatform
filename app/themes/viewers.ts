import topbarCSS from './viewer-topbar-light.css?inline';
import figureCSS from './figure-dark.css?inline';
import digitizerCSS from './digitizer-dark.css?inline';

const styles:Record<string,string>={
  gelfigure:figureCSS,blotfigure:figureCSS,scidigitizer:digitizerCSS,
};

function apply(doc:Document, css:string, active:boolean) {
  const current=doc.head.querySelector<HTMLStyleElement>('style[data-viewer-theme]');
  if(!active){current?.remove();return;}
  if(current){
    if(current.textContent!==css)current.textContent=css;
    return;
  }
  const sheet=doc.createElement('style');
  sheet.setAttribute('data-viewer-theme','');
  sheet.textContent=css;
  doc.head.append(sheet);
}

// The PDF workspace is a separate same-origin document created lazily, after the user selects a PDF.
const pdfHooks=new WeakSet<Document>();
function syncPdf(doc:Document) {
  const nested=doc.querySelector<HTMLIFrameElement>('iframe#experimental-pdf-view')?.contentDocument;
  if(!nested?.head)return;
  const mode=doc.documentElement.dataset.bpTheme;
  nested.documentElement.dataset.bpTheme=mode;
  const source=doc.defaultView?.getComputedStyle(doc.documentElement);
  for(const key of ['canvas','surface','hover','line','text','muted','accent']) {
    const name='--bp-'+key;
    nested.documentElement.style.setProperty(name,source?.getPropertyValue(name)??'');
  }
  apply(nested,digitizerCSS,mode==='dark');
}

export function viewers(id:string,doc:Document,dark:boolean):void{
  if(!doc.head || !doc.body || !doc.defaultView)return;
  if(id==='molstar'){
    // Mol* distributes an alternate stylesheet with its official Viewer bundle.
    const existing=doc.head.querySelector<HTMLLinkElement>('link[data-viewer-theme]');
    if(!dark){existing?.remove();return;}
    if(existing)return;
    const link=doc.createElement('link');
    link.rel='stylesheet';
    link.href='./theme/dark.css';
    link.setAttribute('data-viewer-theme','');
    doc.head.append(link);
    return;
  }
  if(!Object.hasOwn(styles,id))return;
  if(id==='scidigitizer'){
    if(!pdfHooks.has(doc)){
      pdfHooks.add(doc);
      doc.addEventListener('load',e=>{
        if((e.target as HTMLElement)?.id==='experimental-pdf-view')syncPdf(doc);
      },true);
    }
    syncPdf(doc);
  }
  apply(doc,dark?styles[id]:topbarCSS,true);
}
