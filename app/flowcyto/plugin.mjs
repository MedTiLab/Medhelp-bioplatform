// Where FlowCyto connects to the platform, and which of its texts are put into Chinese.
import fs from 'node:fs';
import path from 'node:path';
import { localize } from '../i18n/localize.mjs';

const here = import.meta.dirname, words = (name) => JSON.parse(fs.readFileSync(path.join(here, '../i18n', name), 'utf8'));
const own = (file) => JSON.stringify(path.join(here, file));
const zhTerm = [/^/, `import { zhTerm } from ${own('terms.ts')};\n`];

const PATCHES = {
  'apps/web/src/main.tsx': [
    [/<BrandGlyph \/>\s*<span>FlowCyto<\/span>/, '<ToolSwitcher current="flowcyto" />'],
    // Its own "Connect AI" window opens from the assistant's menu.
    [/(?=<button\s+type="button"\s+className="headerAiBtn")/, '<AssistantButton>'],
    [/(?<=data-testid="header-ai-live-dot" aria-hidden \/>\}\s*<\/button>)/, '</AssistantButton>'],
    [/(?<=\{!s\.zen && <AiConsoleDrawer \/>\})/, '<SharedAssistant />'],
    [/^/, `import { ToolSwitcher } from ${own('../shared/ToolSwitcher.tsx')};\nimport { AssistantButton, SharedAssistant } from ${own('Assistant.tsx')};\n`],
  ],
  'apps/web/src/components/Overlays.tsx': [
    [/(?=  const filtered = actions\.filter\()/, '  usePaletteCommands(actions);\n'],
    [/key\s*\.replace\(\/\(\[a-z\]\)\(\[A-Z\]\)\/g, '\$1 \$2'\)\s*\.replace\(\/_\/g, ' '\)\s*\.replace\(\/\^\.\/, \(ch\) => ch\.toUpperCase\(\)\)/, "zhTerm(key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (ch) => ch.toUpperCase()))"],
    zhTerm, [/item\.label\.startsWith\('Go to '\)/, "item.label.startsWith('转到')"],
    [/item\.label\.endsWith\('Sidebar'\)/, "item.label.endsWith('侧栏')"],
    [/^/, `import { usePaletteCommands } from ${own('commands.ts')};\n`],
  ],
  // The assistant answers with FlowCyto's own notifications.
  'apps/web/src/store/workspaceStore.ts': [
    // The canvas keeps its old masks during evaluation. Don't report those counts as current.
    [/(?=    ev,\n    mask,\n    count,)/, `    evaluating: !result.deps?.every((dep, i) => Object.is(dep, [data, gates, root, study.workspace.transforms][i])),
`],
    [/(?=setLastNotice\(\{ text: clean, tone: inferred)/, 'noticed(clean);\n    '],
    [/role\.replace\('_', ' '\)/, 'zhTerm(role)'],
    [/(?<='Choose a 2D plot to draw a ' \+ )t(?= \+)/, 'zhTerm(t)'],
    [/\(size - family > 1 \? 'ren' : ''\)/, "''"],
    [/\/Skipped\|Cleared\|demo\/i/, '/Skipped|Cleared|demo|跳过|清除|示例/i'],
    zhTerm, [/^/, `import { noticed } from ${own('../shared/commands.ts')};\n`],
  ],
  // Results go to the statistics page next door, not to SigCurve's public website.
  'apps/web/src/store/sigcurveHandoff.ts': [
    [/(?=  \/\/ 2\. Web-to-Web live same-origin tab sync)/, `  const host = findHost();
  if (host) {
    await host.open('sigcurve');
    if (!(await tryBroadcastHandoff(payload, 5000))) throw new Error('“统计”没有收到数据，请再试一次。');
    return { delivered: true, transport: 'web-broadcast', handoffId: payload.handoffId };
  }

`],
    // Side by side in a narrow list, the names have to differ from their first words on; and
    // all events are always 100 % of themselves.
    [/title: 'Populations — % Parent'/, "title: '% Parent'"], [/title: `Populations — MFI/, 'title: `MFI'],
    [/(?=    const header = groupTable\.headers\[colIdx\];)/, "    if (groupTable.headers[colIdx] === 'All Events % Parent') continue;\n"],
    [/'https:\/\/jameshyojaelee\.github\.io\/SigCurve\/'/, "new URL('../sigcurve/', window.location.href).href"],
    [/^/, `import { findHost } from ${own('../shared/bridge.ts')};\n`],
  ],
  'apps/web/src/components/WorkspaceTree.tsx': [
    [/a\.role === 'sample' \? a\.data\.modality : a\.role\.replace\('_', ' '\)/, "zhTerm(a.role === 'sample' ? a.data.modality : a.role)"],
    [/(?<='Role: ' \+\s*)a\.role\.replace\('_', ' '\)/, 'zhTerm(a.role)'], zhTerm,
  ],
  'apps/web/src/components/UI.tsx': [[/(?<=<b>\{)axis(?=\}<\/b>)/, 'zhTerm(axis)'], [/axis(?= \+ ' channel')/, 'zhTerm(axis)'], zhTerm],
  'apps/web/src/components/GateInspector.tsx': [[/(?<=<label>\s*\{)name(?=\}\s*<input)/, 'zhTerm(name)'], zhTerm],
  'apps/web/src/components/CanvasWorkspace.tsx': [[/aria-label=\{t\}/, 'aria-label={toolLabels[t]}'], [/bin\.reasons\.join\(', '\)/, "bin.reasons.map(zhTerm).join('、')"], zhTerm],
  'apps/web/src/components/StatsAndAssaysView.tsx': [
    [/^/, `import { useStatsMarker } from ${own('commands.ts')};\n`],
    [/(?=  const \[sort, order\] = useState\()/, '  useStatsMarker(activeChannel,set);\n'],
    [/(?<=\{sample\.name\} \(\{)sample\.role(?=\}\))/, 'zhTerm(sample.role)'],
    [/(?<=const table = rows\.map\(\(r\) => \{[^[]*\[activeChannel\];\s*return \[\s*)r\.gateName/, "r.gateId === 'root' ? zhTerm(r.gateName) : r.gateName"],
    [/(?<=Test: \{)cohortSuite\.result\.test(?=\})/, 'zhTerm(cohortSuite.result.test)'], [/(?<=Post-hoc: \{)cohortSuite\.result\.postHocMethod(?=\})/, 'zhTerm(cohortSuite.result.postHocMethod)'],
    [/(?<=Post-Hoc \(\{)cohortSuite\.result!\.postHocMethod(?=\})/, 'zhTerm(cohortSuite.result!.postHocMethod)'], [/(?<=<span>\{)row\.feature(?=\}<\/span>)/, 'zhTerm(row.feature)'],
    // The table that is exported and sent on keeps its English headers.
    [/(?<=group\.value\.headers\.map\(\(h, i\) => \(\s*<th key=\{i\}>\{)h(?=\}<\/th>)/, "h.replace(/^Sample$/, '样本').replace(/^All Events/, '全部事件').replace(/ % Parent$/, ' 占父群 %')"], zhTerm,
  ],
  'apps/web/src/components/AgentHubModal.tsx': [
    [/(?<=\(\{)diag\.modality(?=\}\))/, 'zhTerm(diag.modality)'], [/diag\.status\.toUpperCase\(\)/, 'zhTerm(diag.status)'],
    [/iss\.channel \?\? iss\.category/, 'iss.channel ?? zhTerm(iss.category)'], [/iss\.severity\.toUpperCase\(\)/, 'zhTerm(iss.severity)'], zhTerm,
  ],
};

const ENGINE = new Set(['agentic', 'gating', 'compensation', 'cohort-stats', 'cohort-dimred', 'batch-norm', 'qc', 'assays', 'dimred', 'transforms',
  'codecs/fcs', 'codecs/lmd', 'codecs/acs', 'codecs/matrices', 'codecs/xit', 'codecs/xml', 'codecs/wsp', 'codecs/gatingml', 'codecs/workspace'].map((f) => `packages/cyto-core/src/${f}.ts`));

export const flowcyto = (source) => ({
  kind: 'vite', id: 'flowcyto', source,
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.join(source, 'apps/web/package.json'), 'utf8')).version) },
  alias: [
    { find: /^@flowcyto\/cyto-core$/, replacement: path.join(source, 'packages/cyto-core/src/index.ts') },
    { find: /^@flowcyto\/cyto-data$/, replacement: path.join(source, 'packages/cyto-data/src/index.ts') },
    { find: /^@flowcyto\/web\//, replacement: path.join(source, 'apps/web/src') + '/' },
  ],
  plugin: localize({
    name: 'FlowCyto', source, ui: words('flowcyto.zh.json'), engineWords: words('flowcyto.engine.zh.json'), engine: ENGINE, patches: PATCHES,
    leave: {
      'apps/web/src/workers/exports.ts': true, 'apps/web/src/workers/layout.ts': true,
      'apps/web/src/components/LayoutComposer.tsx': ['plotModeLabel'], // titles drawn on the figure
      'apps/web/src/store/sigcurveHandoff.ts': ['buildSigCurveHandoff'], 'apps/web/src/main.tsx': ['handleMobileSendToSigCurve'],
      'apps/web/src/components/StatsAndAssaysView.tsx': ['exportMetadataCsv', 'exportCohortStatsCsv', 'effectSizeLabel'],
    },
  }),
});
