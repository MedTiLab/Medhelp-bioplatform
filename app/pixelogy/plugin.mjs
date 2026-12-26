// Where Pixelogy connects to the platform, and which of its texts are put into Chinese.
import fs from 'node:fs';
import path from 'node:path';
import { localize } from '../i18n/localize.mjs';
import { translatePage } from '../i18n/page-blocks.mjs';

const here = import.meta.dirname, words = (name) => JSON.parse(fs.readFileSync(path.join(here, '../i18n', name), 'utf8'));
const own = (file) => JSON.stringify(path.join(here, file));
const zhTerm = [/^/, `import { zhTerm } from ${own('terms.ts')};\n`];
const nextDoor = [/^/, `import { nextDoor, REPLACES, sendToFlow } from ${own('handoff.ts')};\n`];

const PATCHES = {
  'apps/web/src/lib/data.ts': [
    [/^/, `import { rememberOriginal } from ${own('handoff.ts')};\n`],
    [/return decodedToDataset\(decoded, file\.name\)/, 'return rememberOriginal(decodedToDataset(decoded, file.name), file)'],
    [/return d(?=\n\}\n\n\/\*\*\n \* Evict in-memory)/, 'return rememberOriginal(d, file)'],
  ],
  'apps/web/src/main.tsx': [
    [/(?<=<Panels u=\{u\} v=\{v\} status=\{status\} \/>)/, '<SharedAssistant u={u} v={v} />'],
    [/(?<=<Panels u=\{u\} status=\{status\} \/>)/, '<SharedAssistant u={u} />'],
    [/^/, `import { SharedAssistant } from ${own('Assistant.tsx')};\n`],
  ],
  // The assistant answers with Pixelogy's own notifications.
  'apps/web/src/studio.ts': [
    [/const \[toast, notify\] = useState\(''\)/, "const [toast, showToast] = useState('')\n  const notify = useCallback((text: string) => { if (text) noticed(text); showToast(text) }, [])"],
    [/(?<=    theme,\n    autoTheme,\n)/, '    setLight,\n'],
    [/^/, `import { noticed } from ${own('../shared/commands.ts')};\n`],
  ],
  'apps/web/src/components/Shell.tsx': [
    [/<Wordmark light=\{u\.light\} \/>(?=\s*<IconButton\s+icon=\{u\.compact)/, '<ToolSwitcher current="pixelogy" />'],
    // Its own Copilot opens from the assistant's menu, and still with ⌘J.
    [/(?=<button className="ai" onClick)/, '<AssistantButton>'],
    [/(?<=Copilot<kbd>⌘ J<\/kbd>\s*<\/button>)/, '</AssistantButton>'],
    [/title=\{b \+ ' · ' \+ status\[i\]\}/, "title={b + ' · ' + zhTerm(status[i])}"],
    [/<span>:\{ports\[i\]\}<\/span>/, "<span>{nextDoor(i) ? '' : ':' + ports[i]}</span>"],
    [/^/, `import { ToolSwitcher } from ${own('../shared/ToolSwitcher.tsx')};\nimport { AssistantButton } from ${own('Assistant.tsx')};\nimport { nextDoor } from ${own('handoff.ts')};\n`],
  ],
  // The ⌘K list is also what the assistant can start, so it has to exist outside its window.
  'apps/web/src/components/Panels.tsx': [
    [/function Palette\(props: Props\) \{\n[\s\S]*?(?=  const actions = keymap\(props\)\.slice\(1\)\n)/, 'export function paletteActions(props: Props): [string, string, () => void][] {\n  const { u } = props\n'],
    [/`Mode \$\{idx \+ 1\} · \$\{m\}`/, '`Mode ${idx + 1} · ${zhTerm(m)}`'],
    [/`\$\{assay\.label\} · \$\{assay\.mode\}`/, '`${assay.label} · ${zhTerm(assay.mode)}`'],
    [/(?=  const q = filter\.trim\(\)\.toLowerCase\(\))/, `  return actions.map(([label, tag, run]) => [String(zhTerm(label)), tag, run])
}
function Palette(props: Props) {
  const { u } = props
  const [filter, search] = useState(''),
    [index, choose] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const actions = paletteActions(props)
`],
    zhTerm,
  ],
  'apps/web/src/lib/bridges.ts': [
    [/ports\.map\(\(\) => 'unknown'\)/, "ports.map((_, i) => (nextDoor(i) ? 'on' : 'unknown'))"],
    [/(?<=ports\.forEach\(\(port, i\) => \{\n)/, '        if (nextDoor(i)) return\n'],
    [/^/, `import { nextDoor } from ${own('handoff.ts')};\n`],
  ],
  'apps/web/src/components/Bridges.tsx': [
    [/<code>127\.0\.0\.1:\{ports\[i\]\}<\/code>/, "<code>{nextDoor(i) ? (i ? '旁边的“流式”页' : '旁边的“统计”页') : '127.0.0.1:' + ports[i]}</code>"],
    [/status\[i\] === 'on' \? 'Port reachable' : status\[i\]/, "nextDoor(i) ? '已连上' : status[i] === 'on' ? 'Port reachable' : zhTerm(status[i])"],
    [/await transfer\(0, token, payload\)/, 'if (nextDoor(0)) await sendToSigCurve(payload)\n        else await transfer(0, token, payload)'],
    [/(?<=\} else \{\n)(?=        const bytes = d\.planes)/, `        if (nextDoor(1) && mode === 'ws') {
          u.notify(await sendToFlow('pixelogy.fcs', cells()))
          return
        }
`],
    [/(?<='pixelogy\.fcs',\s*)fcs\(\s*points,[\s\S]*?: undefined,\s*\)(?=,\s*\)\s*\}\s*>\s*<Download)/, 'cells()'],
    [/(?=  const ready = i === 0)/, `  const cells = () => fcs(points, effPx!, d?.sha256 ? { imageId: 'source-' + d.sha256.slice(0, 12), imageSha256: d.sha256, widthUm: d.width * effPx!, heightUm: d.height * effPx! } : undefined)
`],
    [/(?<=\{v\?\.wasmSnap\?\.colocalization && ' ' \+ pairLabel\(d, v\.s\)\}\n)/, "                {nextDoor(0) && ' ' + REPLACES}\n"],
    // The path is only written into the JSON file.
    [/!!path\.trim\(\) && !!effPx && !!points\.length/, '(nextDoor(1) || !!path.trim()) && !!effPx && !!points.length'],
    [/disabled=\{!ready\}(?= onClick=\{\(\) => handoff\('json'\)\})/, 'disabled={!ready || (i === 1 && !path.trim())}'],
    [/placeholder="Absolute path to saved FCS"/, "placeholder={nextDoor(1) ? '存 JSON 时才要填：FCS 文件的完整路径' : 'Absolute path to saved FCS'}"],
    [/(?=<input\s+type="password"\s+autoComplete="off"\s+value=\{token\})/, '{!nextDoor(i) && ('],
    [/(?<=placeholder=\{bridges\[i\] \+ ' token, if required'\}\s*\/>)/, ')}'],
    [/(?<=parsePStashGelLadder,\n)/, '  sendToSigCurve,\n'],
    zhTerm, nextDoor,
  ],
  'apps/web/src/components/BatchPanel.tsx': [
    [/(?=<button\s+type="button"\s+className="secondary"\s+disabled=\{completedCount === 0\}\s+onClick=\{\(\) => \{\s+void sendBatchToSigCurve)/, '{nextDoor(0) && completedCount > 0 && <small>{REPLACES}</small>}\n          '],
    [/^/, `import { nextDoor, REPLACES } from ${own('handoff.ts')};\n`],
  ],
  'apps/web/src/components/AnalysisControls.tsx': [
    [/' positive':' negative'/, "'正':'负'"],
    [/return strength\+direction\+' correlation · '\+chance\+'\.'/, "return strength + (direction || '有') + '相关 · ' + chance + '。'"],
  ],
  // The three questions it answers by itself are found by their wording.
  'apps/web/src/components/AI.tsx': [
    [/\/lane\|band\/i/, '/lane|band|泳道|条带/i'],
    [/\/audit\|reviewer\/i/, '/audit|reviewer|审稿|完整性/i'],
    [/\/coloc\/i/, '/coloc|共定位/i'],
    [/includes\('Preflight flags'\)/, "includes('预检提示')"],
    [/' candidate lanes \(' \+[\s\S]*?' at the detector ceiling across this channel\.'/, "' 条候选泳道（' + (v.d.groundTruth?.lane_centers_x ? '用了样例自带的泳道中心' : '请核对位置') + '）。整个通道有 ' + facts.clipped + ' 到了相机上限。'"],
    [/'Preflight flags · ' \+ findings\.map\(\(\[title\]\) => title\)\.join\(', '\) \+ '\. Review before export\.'/, "'预检提示 · ' + findings.map(([title]) => title).join('、') + '。导出前请先看一遍。'"],
    [/k \+ ' ' \+ value\)/, "zhTerm(k) + ' ' + value)"],
    [/\$\{row\.label\} \(\$\{r\.w\}/, '${zhTerm(row.label)} (${r.w}'],
    zhTerm,
  ],
  'apps/web/src/components/Reports.tsx': [
    [/message: f\.message \}/, 'message: finding(f.message) }'],
    [/\.map\(\(f\) => f\.remediation\)/, '.map((f) => finding(f.remediation))'],
    [/^/, `import { finding } from ${own('findings.ts')};\n`],
  ],
  'apps/web/src/components/V2PathoMicroPanels.tsx': [[/% viable`/, '% 存活`']],
  'apps/web/src/components/V2PhysioEmPreclinPanels.tsx': [[/beat_count\} beats`/, 'beat_count} 次搏动`']],
  'apps/web/src/components/Workbench.tsx': [[/\{line \? 'Line' : 'Center row'\} profile(?=<\/h4>)/, "{line ? '直线' : '中间一行'}的灰度曲线"]],
  // The native viewport owns the camera. Read its stable destination while
  // the spring is moving, and keep percentage zoom anchored at its centre.
  'apps/web/src/components/Viewport.tsx': [
    [/(?=    v\.camera\.current = \(action\) => \{)/, `    Object.assign(v.camera, {
      bpTarget: () => ctrl.target,
      bpZoom: (zoom: number) => {
        const { w, h } = viewSize()
        ctrl.zoomAt(w / 2, h / 2, zoom)
        paint()
      },
    })
`],
  ],
  // The handbook opens in its own tab.
  'apps/web/guide/guide.ts': [
    [/'Light Print' : 'Dark Studio'/, "'浅色打印版' : '深色版'"],
    [/'Switch to Light Print theme' : 'Switch to Dark Studio theme'/, "'换成浅色打印版' : '换成深色版'"],
    [/'Copied!'/, "'已复制'"],
    [/`No chapters, assays, rules, or commands match "\$\{q\}"\.`/, '`手册里没有找到“${q}”。`'],
    [/`Found \$\{hitCount\}[^`]*?for "\$\{q\}":`/, '`“${q}”：${matchedChapters.length} 章里有 ${hitCount} 处`'],
  ],
  // Batch results, too.
  'packages/pixelogy-core/src/bridges/sigcurve.ts': [
    [/(?<=const payload = SigCurveHandoffV1Schema\.parse\(rawPayload\);\n)/, `  const host = findHost();
  if (host) {
    await host.open('sigcurve');
    // SigCurve refuses fields it does not know, even empty ones, and it knows the replicate only as "donor".
    const conditionAssignments = payload.conditionAssignments?.map(({ biologicalReplicateId, ...rest }) => ({ ...rest, donor: rest.donor ?? biologicalReplicateId }));
    if (!(await tryBroadcastChannel(JSON.parse(JSON.stringify({ ...payload, conditionAssignments })), 5000, options.adapter?.createBroadcastChannel))) throw new Error('“统计”没有收到数据，请再试一次。');
    return { delivered: true, tier: 'broadcast_channel', attempts: [{ tier: 'broadcast_channel', status: 'succeeded' }] };
  }
`],
    [/options\.webBaseUrl \?\? SIGCURVE_DEFAULT_WEB_URL/, "options.webBaseUrl ?? new URL('../sigcurve/', window.location.href).href"],
    [/^/, `import { findHost } from ${own('../shared/bridge.ts')};\n`],
  ],
};

// The engine speaks on screen only through its error messages.
const CORE = ['ai/client.ts', 'bridges/pstash.ts', 'bridges/sigcurve.ts', 'models/onnx-runner.ts'].map((file) => `packages/pixelogy-core/src/${file}`);
const ENGINE = new Set(CORE);
// What these write goes into files and other tools; only their error messages are for the screen.
const LEAVE = {
  ...Object.fromEntries([...CORE, ...['batch', 'gates', 'osi-handoff', 'results', 'syntheticFallback'].map((name) => `apps/web/src/lib/${name}.ts`)].map((file) => [file, true])),
  'apps/web/src/components/Reports.tsx': ['viewerMethods'],
};

// Internal names that Pixelogy puts on screen as they are; see terms.ts.
const TERMS = {
  'AI.tsx': /^(p|u\.privacy|turn\.parsed\.draftText\.kind\.replace\('_', ' '\))$/,
  'AnalysisControls.tsx': /^(m|name|short|gatePreset|f|s\.gateFeature|'Nuclei'|'Nuclear')$/,
  'BatchPanel.tsx': /^(m|r\.mode|r\.status|r\.primaryMetricLabel|r\.reviewer2Status\.toUpperCase\(\))$/,
  'Bridges.tsx': /^name$/,
  'Panels.tsx': /^(name|key|u\.panel|d\.name)$/,
  'Reports.tsx': /^(status|badge|profile\.notes|\(activeTranspiled\?\.overallParity \?\? pyResult\.overallParity\)\.toUpperCase\(\))$/,
  'Shell.tsx': /^(name|title|u\.privacy|u\.data\.name|spec\.short|s\.name|f\.(name|short|detail)|detail|spec\.detail)$/,
  'AdvancedModes.tsx': /^(report\.verdict\.toUpperCase\(\)|r\.roi_id)$/,
  'V2AssayChrome.tsx': /^(label|value|notice)$/,
  'V2MolbioFluoroPanels.tsx': /^report\.dual_probe\.research_classification$/,
  'Workbench.tsx': /^([gxpbktm]|st|sc|lay|title|toolName|item\.lut|(r|sel)\.kind|row\.label|v\.backend|'Line')$/,
};

export const pixelogy = (source) => {
  const wasm = path.join(here, '../../vendor/wasm');
  const binary = path.relative(path.join(source, 'packages/pixelogy-data/src'), path.join(wasm, 'pixelogy_wasm_bg.wasm')).split(path.sep).join('/');
  return {
    kind: 'vite', id: 'pixelogy', source, pages: ['guide/index.html'],
    alias: [
      ...['data', 'core', 'gpu'].map((name) => ({ find: new RegExp(`^@pixelogy/${name}$`), replacement: path.join(source, `packages/pixelogy-${name}/src/index.ts`) })),
      { find: /^@pixelogy\/web\//, replacement: path.join(source, 'apps/web/src') + '/' },
    ],
    // Its engine loads this file by name while running, so the bundler does not see it.
    more: { name: 'pixelogy-wasm-loader', generateBundle() { this.emitFile({ type: 'asset', fileName: 'wasm/pixelogy_wasm.js', source: fs.readFileSync(path.join(wasm, 'pixelogy_wasm.js')) }); } },
    page: (html) => translatePage(html, words('pixelogy.guide.zh.json')).replaceAll('href="../"', 'href="../../?tool=pixelogy"').replaceAll('href="../download/"', 'href="https://jameshyojaelee.github.io/Pixelogy/download/" target="_blank" rel="noopener noreferrer"'),
    plugin: localize({
      name: 'Pixelogy', source, ui: words('pixelogy.zh.json'), engineWords: words('pixelogy.engine.zh.json'), engine: ENGINE, leave: LEAVE,
      patches: {
        ...PATCHES,
        'packages/pixelogy-data/src/wasm-bridge.ts': [[/'\.\.\/wasm\/pixelogy_wasm_bg\.wasm'/, JSON.stringify(binary)]],
      },
      terms: { match: (file, code) => !!TERMS[file]?.test(code), module: path.join(here, 'terms.ts') },
    }),
  };
};
