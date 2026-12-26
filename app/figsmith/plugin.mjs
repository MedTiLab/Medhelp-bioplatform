import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { localize } from '../i18n/localize.mjs';
import { translatePage } from '../i18n/page-blocks.mjs';

const own = file => JSON.stringify(path.join(import.meta.dirname, file));
const words = file => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../i18n', file), 'utf8'));
const patches = {
  'apps/web/src/ui/PersonalAiDrawer.tsx': [
    [/^/, `import { detectNative, submitDrawer } from ${own('nativeCopilot.ts')};\n`],
    // Never override an explicit model choice. The upstream Codex default
    // varies by release, so a fresh browser should use its installed CLI default.
    [/codex: "gpt-6.3-astra",/, 'codex: CLI_DEFAULT_MODEL,'],
    [/const \[rt, report\] = await Promise.all\(\[getDesktopRuntimeInfo\(\), detectCopilotProviders\(\)\]\);/,
      `const web = !env.isTauri ? await detectNative().catch(()=>null) : null;
       const [rt, report] = web ? [null,web] as const : await Promise.all([getDesktopRuntimeInfo(), detectCopilotProviders()]);`],
    [/const verified = env.isTauri/, 'const verified = !!web?.available || env.isTauri'],
    [/const badgeLabel = !env.isTauri/, 'const badgeLabel = !mcpConnected && !env.isTauri'],
    [/const handleRunPrompt = async \(\) => \{/, 'const handleRunPrompt = async (copyOnly=false) => {'],
    [/if \(mcpConnected && runtime\) \{/, `if (mcpConnected && !env.isTauri && !copyOnly) {
      if(!activeProvider?.available){setOutput(activeProvider?.blockedReason || "此服务尚不可用。");return;}
      if(!submitDrawer({provider:selectedProvider,prompt:text,model:effectiveModel,effort:selectedEffort,privacyTier,
        mode:isAnimateMode?"animate":"build",motionBrief}))setOutput("当前任务还在运行。");
      else setPrompt("");
      return;
    }
    if (mcpConnected && runtime) {`],
    [/(?=<button\s+type="button"\s+className="primary sm"\s+disabled=\{running \|\| !prompt\.trim\(\) \|\| cloudBlockedByAirgap \|\| customMissing\})/,
      `{!env.isTauri && mcpConnected && <button type="button" disabled={running || !prompt.trim()} className="secondary sm" onClick={()=>void handleRunPrompt(true)}>复制说明</button>}\n            `],
  ],
  'apps/web/src/ui/App.tsx': [
    [/^/, `import { usePlatform } from ${own('Assistant.tsx')};\n`],
    [/const \{ report \} = useReportState\(\);/, 'const review = useReportState(); const { report } = review; usePlatform(review, A.placeIncoming);'],
  ],
  'apps/web/src/ui/Chrome.tsx': [
    [/^/, `import { ToolSwitcher } from ${own('../shared/ToolSwitcher.tsx')};\nimport { togglePlatform, usePlatformOpen } from ${own('Assistant.tsx')};\n`],
    [/<div className="brand">\s*<FigSmithMark[^>]*\/>\s*<span className="brand-wordmark">\s*FigSmith\s*<\/span>\s*<\/div>/, '<ToolSwitcher current="figsmith" />'],
    [/const aiOpen = useStudio\(\(s\) => s.aiDrawerOpen\);/, 'const aiOpen = usePlatformOpen();'],
    [/onClick=\{\(\) => studio.set\(\{ aiDrawerOpen: !aiOpen \}\)\}/, 'onClick={togglePlatform}'],
    [/"⌘ J" : "Ctrl J"/, '"⇧⌘A" : "Ctrl ⇧ A"'],
    [/aria-label="Copilot"/, 'aria-label="共用助手"'],
    [/<span>Copilot<\/span>/, '<span>助手</span>'],
  ],
  'apps/web/src/ui/tooltipCatalog.ts': [
    [/title: "Personal AI Copilot",\s*shortcut: "⌘J",[\s\S]*?(?=guideSection: "byo-ai")/,
      'title: "共用助手", shortcut: "⇧⌘A", summary: "查看画板、检查投稿要求或执行组图命令。", howTo: "可从助手菜单或用 ⌘J 打开原版 Copilot。", '],
  ],
  'apps/web/src/ui/LibraryDialog.tsx': [
    [/^/, `import { MedicalPanel } from ${own('MedicalPanel.tsx')};\n`],
    [/const open = useStudio\(\(s\) => s.libraryOpen\);/, `const open = useStudio((s) => s.libraryOpen);
  const [medical,setMedical] = useState(false);
  useEffect(()=>{if(!open)setMedical(false);},[open]);`],
    [/ro.disconnect\(\);\s*\}, \[open\]\);/, 'ro.disconnect(); }, [open, medical]);'],
    [/(?=<div className="lib-header">)/, `{medical ?
      <MedicalPanel zeroOnly={zeroOnly} place={A.placeMedical} close={()=>closeDialog(false)} back={()=>setMedical(false)}/> : <>`],
    [/(?=\{ICON_CATEGORIES.map\(\(cat\) =>)/, `<button className="lib-cat-btn" type="button" onClick={()=>setMedical(true)}>本机医学素材库</button>`],
    [/(?<=<\/div>\n        <\/div>)(?=\n      <\/div>\n    <\/div>\n  \);)/, '</>}'],
  ],
  'apps/web/src/scene/store.ts': [
    [/doc.provenance\[e.node.id\] = e.source;/, 'doc.provenance[e.node.id] = e.source; const credit = (e as {credit?: Credit}).credit; if(credit) doc.attribution[credit.id]=credit;'],
  ],
  'apps/web/src/catalog/catalog.ts': [
    [/sha256_raw: i.sha256_norm,/, 'sha256_raw: i.sha256_raw ?? i.sha256_norm,'],
    [/sha256_verbatim: i.sha256_norm,/, 'sha256_verbatim: i.sha256_verbatim ?? i.sha256_norm,'],
    [/(?=sha256_norm: string;\s*bytes: number;)/, 'sha256_raw?:string; sha256_verbatim?:string; '],
  ],
  'apps/web/src/state/actions.ts': [
    [/^/, `import { medicalCredit, type Material } from ${own('medical.ts')};\n`],
    [/(?<=async function linkRasterBytesAsPanel\(pngBytes: Uint8Array, fileName: string, umPerPx: number \| null = null)\)/, ', item?: Material)'],
    [/(?<=const ins = insertEdits\(d, node, panelId\);\n  )if \(commit\(\[\{ op: "bind", node, source \},(?= \.\.\.ins.slice\(1\)\], `Import)/, `const credit=item && medicalCredit(item,sha,px);
  if(credit) node.creditIds=[credit.id];
  if (commit([{ op: "bind", node, source, ...{credit} },`],
    [/(?<=export async function importExternalSvg\(\s+svgText: string,\s+filename\?: string,\s+at\?: \{ origin: Point; parent: Id \| null \},)/, ' item?: Material,'],
    [/(?=registerCustomSvgIcon\(icon, sanitizedSvg\);)/, `if (item) Object.assign(icon, medicalCredit(item,icon.sha256_norm,icon.viewBox),{ports:icon.ports});
    `],
    [/(?=export async function importSvgFile\()/, `export async function placeMedical(file: File,item: Material) {
      ensureActiveStudioDoc(item.id);
      if(item.format==='svg') return (await importExternalSvg(await file.text(), file.name, undefined, item))?.id;
      if(await linkRasterBytesAsPanel(await rasterFileToPngBytes(file),file.name,null,item))return studio.get().selection[0];
    }
    `],
    // Keep the source SVG together as a single object. The regular editable-path
    // importer can discard labels, masks or gradients from an exported figure.
    [/(?=export async function openFilePayload\()/, `
export async function placeIncoming(name: string, bytes: Uint8Array, svg: boolean) {
  ensureActiveStudioDoc(name.replace(/\\.[^.]+$/, ""));
  if (svg) return (await importExternalSvg(new TextDecoder().decode(bytes), name))?.id;
  if (await linkRasterBytesAsPanel(bytes, name, null)) return studio.get().selection[0];
}
`],
  ],
};

// The handbook in public/ is copied as-is by Vite. Translate the output only.
function handbook() {
  return {
    name: 'figsmith-guide',
    writeBundle({ dir }) {
      const edit = (file, fn) => {
        const target = path.join(dir, 'guide', file);
        fs.writeFileSync(target, fn(fs.readFileSync(target, 'utf8')));
      };
      edit('index.html', html => translatePage(html, words('figsmith.guide.zh.json')).replaceAll('href="../"', 'href="../../?tool=figsmith"'));
      edit('assets/guide.js', js => js.replace("'Light Paper'", "'浅色'").replace("'Obsidian Dark'", "'深色'")
        .replace("'Copied!'", "'已复制'").replace("'Copy'", "'复制'")
        .replace("'No chapters or shortcuts match “' + q + '”.'", "'没有与“' + q + '”匹配的章节或快捷键。'")
        .replace(/'Found '\s*\+[\s\S]*?'”:';/, "'“' + q + '”共匹配 ' + matchedChapters.length + ' 章，' + totalHighlights + ' 处。';"));
    },
  };
}

function prepareCopilot(){
  const base=path.resolve(import.meta.dirname,'../../.cache/figsmith-cli');
  const runner=path.join(base,'copilot-runner');
  const inputs=['build.mjs','Cargo.lock','Cargo.toml',...fs.readdirSync(path.join(import.meta.dirname,'runner/src')).map(f=>'src/'+f)];
  if(!fs.existsSync(runner)||!fs.existsSync(path.join(base,'packs/pack-core-hero.fspack'))||
    inputs.some(file=>fs.statSync(path.join(import.meta.dirname,'runner',file)).mtimeMs>fs.statSync(runner).mtimeMs))
    execFileSync(process.execPath,[path.join(import.meta.dirname,'runner/build.mjs')],{stdio:'inherit'});
}
export const figsmith = source => {
  prepareCopilot();
  return {
    id: 'figsmith', kind: 'vite', source,
    alias: [
      { find: /^@figsmith\/web\//, replacement: path.join(source, 'apps/web/src') + '/' },
      { find: '../wasm/figsmith_wasm.js', replacement: path.join(import.meta.dirname, '../../vendor/wasm/figsmith_wasm.js') },
    ],
    more: handbook(),
    plugin: localize({
      name: 'FigSmith', source, uiDir: 'apps/web/src/ui', patches, ui: words('figsmith.zh.json'),
      leave: { 'apps/web/src/ui/VectorToolEngine.ts': true },
    }),
  };
};
