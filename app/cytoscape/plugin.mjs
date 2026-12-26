import { own,change } from '../official.mjs';
import fs from 'node:fs';
import path from 'node:path';
import words from '../i18n/cytoscape.zh.json' with {type:'json'};

// Translate only authored text and label properties. In particular keep
// network keys, table column names, layout algorithm names and IDs intact.
function labels(code,relative){
  const exact=(all,b,key,e)=>Object.hasOwn(words,key)?b+words[key]+e:all;
  if(/^Onboarding\/(content|tours)\//.test(relative)) {
    return code.replace(/(')([^'\n]+)(')/g,exact);
  }
  return code.replace(/(>\s*)([^<>{}]*?[A-Za-z][^<>{}]*?)(\s*<)/g,
      (all,b,text,e)=>exact(all,b,text.replace(/\s+/g,' '),e))
    .replace(/(\b(?:label|disabledTooltip|aria-label|primary|message|title|placeholder)(?:=|: )["'])([^"'\r\n]+)(["'])/g,exact)
    .replace(/(')(Undo|Redo|Opening sample networks…|Open Sample Networks|Sign-in is disabled for this instance|Type to search)(')/g,exact)
    .replace(/CX2 files: the same network size limits as networks from NDEx. Other\s+files: under \{OTHER_FILE_MAX_SIZE_MB\}MB\./,'CX2 文件与 NDEx 网络的大小上限相同。其他文件须小于 {OTHER_FILE_MAX_SIZE_MB} MB。')
    .replace('Export {fileType.toUpperCase()}', '导出 {fileType.toUpperCase()}')
    .replace('Zoom: {Math.round(zoom * 100)}%', '缩放 {Math.round(zoom * 100)}%')
    .replace('Appearance: ${current.label}','外观 · ${current.label}')
    .replace('Undo - ${description}','撤销 · ${description}').replace('Redo - ${description}','重做 · ${description}')
    .replace('This workspace was created at ${dateFormatter(workspace.creationTime)}','工作区创建于 ${dateFormatter(workspace.creationTime)}')
    .replace('>\n              Nodes\n','>\n              节点\n').replace('>\n              Edges\n','>\n              边\n');
}
export const cytoscape=source=>own('cytoscape',source,{
  env:{VITE_DISABLE_KEYCLOAK:'1'},
  prepare(dir){
    const file=path.join(dir,'src/assets/config.json');
    const config=JSON.parse(fs.readFileSync(file));
    Object.assign(config,{urlBaseName:'/cytoscape/',googleAnalyticsId:'',errorReportEndpoint:''});
    fs.writeFileSync(file,JSON.stringify(config));
    change(dir,'src/App.tsx',/\{!isEmbed && <CookieConsentWidget \/>\}/,'');
    change(dir,'src/App.tsx',/<CssVarsProvider theme=/,'<CssVarsProvider modeStorageKey="cyweb.mui-mode" colorSchemeStorageKey="cyweb.mui-color-scheme" theme=');
    for(const f of ['data/db/browserStorageInventory.ts','features/Manual/components/BrowserStorageView.tsx']){
      const target=path.join(dir,'src',f);
      fs.writeFileSync(target,fs.readFileSync(target,'utf8').replaceAll("'mui-","'cyweb.mui-"));
    }
    const features=path.join(dir,'src/features');
    for(const rel of fs.readdirSync(features,{recursive:true})){
      if(!/^(?:Onboarding|NetworkPanel|Workspace|ToolBar|TableBrowser|SummaryPanel|Login|NetworkSearch|FloatingToolBar|FileDropzoneDialog)\b.*\.tsx?$/.test(rel) || /\.(spec|test)\./.test(rel)) continue;
      const f=path.join(features,rel), before=fs.readFileSync(f,'utf8'), after=labels(before,rel);
      if(before!==after) fs.writeFileSync(f,after);
    }
    const bar='ToolBar/ToolBar.tsx';
    change(features,bar,/export const ToolBar = \(\): JSX.Element => \{/,
      fs.readFileSync(path.join(import.meta.dirname,'toolbar.txt'),'utf8')+'\n$&\n  usePlatformToolbar()');
    change(features,bar,/<img src=\{logo\} alt="Cytoscape Logo" \/>/,'<bp-tools compact current="cytoscape" />');
    // Use the menu's own completion callback so moving nodes is undoable.
    change(features,'ToolBar/LayoutMenu/index.tsx',/  const getMenuItems = \(\): ToolbarMenuItem\[\] => \{/, `  useEffect(()=>{
    const engine=layoutEngines.find(e=>e.name==='Cytoscape.js')
    if(!engine || startDisabled) return
    window.bpCyLayout={id:targetNetworkId, apply(name){
      const algorithm=engine.algorithms[name]
      if(!algorithm || elementCount > (algorithm.threshold ?? Infinity)) throw new Error('此网络无法使用该布局。')
      return new Promise((resolve,reject)=>{
        if(!runEngineLayout({engine,algorithm,network:target,networkId:targetNetworkId,
            startLayout,setIsRunning,hasNetwork,onFailed:reject,
            afterLayout:positions=>{afterLayout(positions); resolve()}}))
          reject(new Error('请等待上次布局计算完成。'))
      })
    }}
    return ()=>{delete window.bpCyLayout}
  })
$&`);
    change(features,'ToolBar/DataMenu/index.tsx',/^/,"import {useEffect as usePlatformEffect} from 'react'\n");
    change(features,'ToolBar/DataMenu/index.tsx',/  const builtInItems: MenuItem\[\] = \[/,`  usePlatformEffect(()=>{
      window.bpCyFiles={open:handleOpenFileUpload,image:handleOpenExportImage,table:handleOpenExportTable}
      return ()=>{delete window.bpCyFiles}
    })
$&`);
  },
  page: html=>html.replace(/<link[^>]+rel="(?:preconnect|dns-prefetch)"[^>]*>/gi,'')
    .replace('<html lang="en">','<html lang="zh-CN">')
    .replace('<head>',`<head><style>
      [data-testid=toolbar] bp-tools{--ink:white;--mute:#ccc;--hover-bg:#ffffff20;--edge:#ffffff40;--elev:#2a2a2a;align-self:center;margin-right:8px}
      @media(max-width:1100px){[data-testid=toolbar-menubar] button{min-width:0;padding-inline:8px;white-space:nowrap}}
    </style><script>if(location.pathname.endsWith('/index.html'))history.replaceState(null,'','./'+location.search+location.hash)</script>`)
});
