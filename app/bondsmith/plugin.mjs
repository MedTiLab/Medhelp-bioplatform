import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { localize } from '../i18n/localize.mjs';
import { translatePage } from '../i18n/page-blocks.mjs';

const here = import.meta.dirname;
const own = name => JSON.stringify(path.join(here, name));
const words = name => JSON.parse(fs.readFileSync(path.join(here, '../i18n', name), 'utf8'));
const appDir = 'apps/desktop';
const patches = {
  'apps/desktop/src/components/TitleBar.tsx': [
    [/^/, `import { ToolSwitcher } from ${own('../shared/ToolSwitcher.tsx')};\n`],
    [/<div className="traffic-light-spacer" data-tauri-drag-region \/>/, '<ToolSwitcher current="bondsmith" />'],
    [/\["spectra", "⌘2", "Spectra"\]/, '["spectra", "⌘2", "谱图"]'],
    [/\["assign", "⌘3", "Assign"\]/, '["assign", "⌘3", "归属"]'],
    [/AI &amp; MCP/, '助手'],
    [/AI Assistant & MCP Hub \(⇧⌘I\)/, '打开或收起助手（⇧⌘A）'],
  ],
  'apps/desktop/src/components/CommandPalette.tsx': [
    [/Global: "Global"/, 'Global: "全局"'],
    [/Spectra: "Spectra"/, 'Spectra: "谱图"'],
    [/const PALETTE_ITEMS:/, 'export const PALETTE_ITEMS:'],
  ],
  'apps/desktop/src/App.tsx': [
    [/^/, `import { useAssistant } from ${own('Assistant.tsx')};\n`],
    [/import \{ CommandPalette \}/, 'import { CommandPalette, PALETTE_ITEMS }'],
    [/(?=  const effectiveShowStudyTree =)/, `  const assistant = useAssistant({
    study, properties, activeMode, spectra, multiplets, assignLinks, theme, dirty, selection, activeTool,
    importStructure: async path => {
      if (!(await settleDrafts())) return '已取消。';
      const receipt=await drawImportFile(path,false);
      if (!receipt.ok) throw new Error(receipt.message);
      setActiveMode('draw');
      await afterEdit(receipt);
      drawRef.current?.fitCamera();
      return '画布现有 '+receipt.atoms+' 个原子、'+receipt.bonds+' 个键。';
    },
    updateProperties: setProperties,
    palette: PALETTE_ITEMS, execute: action => executeAction(action, getEphemeralSnapshot().hoveredHit?.id),
    setDark: dark => { if ((theme === 'dark') !== dark) handleToggleTheme(false); },
    openNative: () => setAiOpen(true),
    revision: editSeqRef.current,
  });
`],
    [/aiOpen=\{aiOpen\}\s*onToggleAi=\{\(\) => setAiOpen\(\(v\) => !v\)\}/, 'aiOpen={assistant.open} onToggleAi={assistant.toggle}'],
    // Both pages stay mounted. Do not mark the source as safe to close after a handoff.
    [/if \(hasNativeBondSmithPlugin\(\)\) await sendToFigsmith\(\);\s*else await requestOpen\(\{ kind: "figsmith" \}\);/, 'await sendToFigsmith();'],
    [/  useEffect\(\(\) => \{\n    if \(mobileHost \|\| !hasNativeBondSmithPlugin\(\) \|\| !readAutoCheckUpdates\(\)\) return;[\s\S]*?\}, \[mobileHost\]\);/, ''],
  ],
  'apps/desktop/src/components/DrawInspector.tsx': [
    [/\{properties.inchi_key\}/, '{properties.inchi_key === "Not available in the browser version (needs RDKit)" ? "网页版不含 RDKit，无法生成 InChIKey" : properties.inchi_key}'],
  ],
  'apps/desktop/src/components/GuideBookModal.tsx': [
    [/src="\/guide\/index.html"/, 'src="./guide/index.html"'],
  ],
  'apps/desktop/src/ipc/client.ts': [
    [/^/, `import { browserFiles, sendSvg } from ${own('browser.ts')};\n`],
    // Use the existing browser payload/file paths only for commands that use
    // the host filesystem. Keep the desktop layout, native AI and shortcuts.
    [/  osiPlatform,/, '  osiPlatform as nativePlatform,'],
    [/(?=const HAS_WASM_ENGINE = )/, 'const osiPlatform = { ...nativePlatform, ...browserFiles };\n'],
    ...['copyToClipboard', 'saveStudyDialog', 'openStudyDialog', 'exportStructureDialog', 'pickBrukerDialog',
      'exportStructureWithOptions', 'spectraDraftExperimental', 'spectraExportFigure', 'exportConformerXyz',
      'exportChemicalFormatDialog', 'copyChemicalText', 'openMultiVendorSpectrumDialog', 'loadOverlaySpectrumDialog'
    ].map(name => [new RegExp('(?<=export async function ' + name + '\\([^{}]*?\\)\\s*:[^{}]*?\\{\\s*if \\()isOsiMobileHost\\(\\)'), 'HAS_WASM_ENGINE || isOsiMobileHost()']),
    [/\bif \(isOsiMobileHost\(\)\) \{\s*const t0 = performance.now\(\);\s*const host = getOsiHost\(\)!;/, 'if (HAS_WASM_ENGINE) {'],
    [/    const fileName = payload.suggested_name \|\| "bondsmith-structure.svg";[\s\S]*?(?=\n  \}\n  if \(isTauriRuntime\(\)\))/, '    return sendSvg(payload);'],
    [/"https:\/\/jameshyojaelee.github.io\/BondSmith\/guide\/"/, 'new URL("./guide/index.html", location.href).href'],
    [/to iOS clipboard/, 'to clipboard'],
  ],
};

// The checked-out Rust release already exists. Run the binding step of
// build-wasm.mjs on that release without downloading wasm-pack or rebuilding it.
function assets(source, bindings) {
  return {
    name: 'bondsmith-browser',
    buildStart() {
      const engine = path.join(here, '../../vendor/wasm/bondsmith_wasm.wasm');
      const bindgen = path.join(here, '../../vendor/bin/wasm-bindgen');
      fs.mkdirSync(bindings, { recursive: true });
      execFileSync(fs.existsSync(bindgen) ? bindgen : 'wasm-bindgen', ['--target', 'web', '--out-dir', bindings, engine], { stdio: 'inherit' });
      const wasm = fs.readFileSync(path.join(bindings, 'bondsmith_wasm_bg.wasm'));
      if ([process.env.HOME, source].some(s => s && wasm.includes(s))) throw new Error('BondSmith 的引擎里包含本机路径。');
    },
    writeBundle({ dir }) {
      const guide = path.join(dir, 'guide');
      const index = path.join(guide, 'index.html');
      fs.writeFileSync(index, translatePage(fs.readFileSync(index, 'utf8'), words('bondsmith.guide.zh.json')));
      const script = path.join(guide, 'assets/guide.js');
      const js = fs.readFileSync(script, 'utf8')
        .replace("'Light Paper' : 'Obsidian Dark'", "'浅色' : '深色'")
        .replace("'Copied!'", "'已复制'").replace("|| 'Copy'", "|| '复制'")
        .replace("'No chapters or shortcuts match “' + q + '”.'", "'没有找到与“' + q + '”匹配的章节或快捷键。'")
        .replace(/'Found ' \+[\s\S]*?'”:';/, "'“' + q + '”出现在 ' + matchedChapters.length + ' 章中，共 ' + totalHighlights + ' 处。';");
      fs.writeFileSync(script, js);
    },
  };
}

export const bondsmith = source => {
  const bindings = path.join(here, '../../.cache/build/bondsmith/wasm');
  return {
    id: 'bondsmith', source, kind: 'vite', appDir, tailwind: false,
    define: { 'import.meta.env.VITE_OSI_MOBILE': '"1"' },
    alias: [
      { find: /^@bondsmith\/web\//, replacement: path.join(source, appDir, 'src') + '/' },
      { find: '@fonts', replacement: path.join(source, 'assets/fonts') },
      { find: '@bondsmith/wasm-engine', replacement: path.join(bindings, 'bondsmith_wasm.js') },
    ],
    plugin: localize({ name: 'BondSmith', source, appDir, tailwind: false, patches, ui: words('bondsmith.zh.json') }),
    more: assets(source, bindings),
  };
};
