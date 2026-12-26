import path from 'node:path';
import { localize } from '../i18n/localize.mjs';
import ui from '../i18n/pstash.zh.json' with {type:'json'};
const file=n=>JSON.stringify(path.join(import.meta.dirname,n));
export const pstash=source=>({
  id:'pstash',kind:'vite',source,pages:['guide/index.html'],
  alias:[...Object.entries({'bio-data':'bio-data/src/index','bio-core':'bio-core/src/index','bio-core/types':'bio-core/src/types/index','bio-core/fixtures':'bio-core/src/fixtures/starter-plasmids','lims-core':'lims-core/src/index','sync-client':'sync-client/src/index'}).map(([k,v])=>({find:new RegExp('^@pstash/'+k+'$'),replacement:path.join(source,'packages',v+'.ts')})),
    {find:/^@pstash\/web\//,replacement:path.join(source,'apps/web/src/')}],
  plugin:localize({name:'pStash',source,uiDir:'apps/web/src/components',ui,patches:{
    'apps/web/src/components/layout/TitleBar.tsx':[
      [/^/,`import {ToolSwitcher} from ${file('../shared/ToolSwitcher.tsx')};\nimport {toggleAssistant} from ${file('assistant.ts')};\n`],
      [/<img\s+data-tauri-drag-region\s+src="\.\/favicon.svg"[^]*?pStash\s*<\/span>/,'<ToolSwitcher current="pstash" />'],
      [/onClick=\{\(\) => setAiSidebarOpen\(!aiSidebarOpen\)\}/,'onClick={toggleAssistant}']
    ]
  }})
});
