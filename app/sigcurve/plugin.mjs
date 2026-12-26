// Where SigCurve connects to the platform, and which of its texts are put into Chinese.
import fs from 'node:fs';
import path from 'node:path';
import { localize } from '../i18n/localize.mjs';

const here = import.meta.dirname, words = (name) => JSON.parse(fs.readFileSync(path.join(here, '../i18n', name), 'utf8'));
const own = (file) => JSON.stringify(path.join(here, file));

const PATCHES = {
  'apps/web/src/components/TopToolbar.tsx': [
    [/s\.isOsiMobile && \((?=\s*<button[^>]*data-testid="export-menu-figsmith")/, '(s.isOsiMobile || window.parent !== window) && ('],
    [/<div className="sc-brand">\s*<SigCurveLogoMark size=\{20\} \/>\s*<span className="sc-brand-label">SigCurve<\/span>\s*<\/div>/, '<ToolSwitcher current="sigcurve" />'],
    [/^/, `import { ToolSwitcher } from ${own('../shared/ToolSwitcher.tsx')};\n`],
  ],
  'apps/web/src/App.tsx': [
    [/<AssistantDrawer(?=\s)/, '<SharedAssistant'],
    [/^/, `import { SharedAssistant } from ${own('Assistant.tsx')};\n`],
  ],
  'apps/web/src/components/CommandPalette.tsx': [
    [/(?=      \.\.\.\(s\.isOsiMobile\s*\? \[\s*\{\s*id: 'tool-send-figsmith')/, `      ...(window.parent !== window && !s.isOsiMobile ? [
        {id:'tool-send-figsmith',group:'Tools & Export' as const,label:'把图发送到组图',icon:'external-link' as const,
          keywords:'figsmith send svg',run:()=>{void s.sendFigureToFigSmith();}}
      ]:[]),\n`],
    [/(?=  const flatOrdered = useMemo\()/, '  useSharedCommands(allCommands, scoreCommand);\n'],
    [/^/, `import { useSharedCommands } from ${own('../shared/commands.ts')};\n`],
  ],
  // Its command executor normally exists only while its drawer is open.
  'apps/web/src/components/AssistantDrawer.tsx': [
    [/  if \(!open\) return null;\n(?=\n  const handleCopySubContext)/, ''],
    [/(?=  const handleNlSubmit = )/, '  shareExecutor((text) => parseNaturalLanguageIntent(text, wsWithSnapshot), executeIntent);\n  if (!open) return null;\n\n'],
    [/^/, `import { shareExecutor } from ${own('commands.ts')};\n`],
  ],
  'apps/web/src/components/ToastStack.tsx': [
    [/(?<=export function inferToastTone\(message: string\): ToastTone \{\n)/, '  const tone = toneOf(message);\n  if (tone) return tone;\n'],
    [/^/, `import { toneOf } from ${own('tone.ts')};\n`],
  ],
  // The docked panel is part of the page, so Escape should not close it. The assistant answers
  // with SigCurve's own notifications.
  'apps/web/src/store/workspaceStore.tsx': [
    [/^/, `import { findHost } from ${own('../shared/bridge.ts')};\n`],
    [/(?=    if \(!host\) \{\s*notify\('Send to FigSmith is available)/,`    const platform = findHost();
    if (platform) {
      if (!window.confirm('将当前图的 SVG 放入“组图”画布。若在组图首页，会新建画板。继续吗？')) return false;
      try {
        const receipt=await platform.give('figsmith',[{name:fileName,bytes}]);
        notify(receipt);
        return true;
      } catch (e) { notify(e instanceof Error ? e.message : '没有确认接收。'); return false; }
    }
`],
    [/(?<=const notify = useCallback\(\(msg: string\) => \{\n)/, '    noticed(msg);\n'],
    [/^/, `import { noticed } from ${own('../shared/commands.ts')};\n`],
    [/if \(assistantOpen\) \{(?=\s*setAssistantOpen\(false\);\s*return;)/, "if (assistantOpen && document.documentElement.dataset.docked !== 'true') {"],
  ],
  'apps/web/src/components/StatusBar.tsx': [[/s\.activePlot\.representation\.replaceAll\('_', ' '\)/, 'zhTerm(s.activePlot.representation)'], [/^/, `import { zhTerm } from ${own('terms.ts')};\n`]],
  'apps/web/src/components/AnalysisView.tsx': [[/(?=function buildHeroKpis\()/, 'export ']],
  'packages/stat-core/src/agentic/auto-analyze.ts': [[/(?=function buildFindingsAndHeadline\()/, 'export ']],
};
const ENGINE = new Set(['guardrails/diagnostics', 'agentic/peer-review', 'agentic/figure-critic', 'agentic/auto-analyze', 'agentic/intent-parser', 'dag/evaluator', 'dag/transforms', 'stats/reml', 'stats/nested'].map((f) => `packages/stat-core/src/${f}.ts`));

// Internal names that SigCurve puts on screen as they are; see terms.ts.
const TERMS = /^(AnalysisView|AssistantDrawer|CommandPalette|DataGrid|Inspector|TopToolbar|AgentHubModal|AnalyzeAndTableModals|ImportWizardModal|VerifyMathModal)\.tsx$/;
const TERM = /\.(\w*[kK]ind|constraint|ciStatus|\w*[mM]ethod|representation|design|source|\w*[pP]osition|severity|test|variant|category|actor|direction|channel|scope|appliedCorrection|description)$|\.(replace|replaceAll)\(('_'|\/_)|\.toUpperCase\(\)$|^(category|fixture\.name|f\.name|ef\.label)$/;
export const sigcurve = (source) => ({
  kind: 'vite', id: 'sigcurve', source, pages: ['guide/index.html'],
  alias: [
    { find: /^@sigcurve\/stat-core$/, replacement: path.join(source, 'packages/stat-core/src/index.ts') },
    { find: /^@sigcurve\/stat-core\/schema$/, replacement: path.join(source, 'packages/stat-core/src/schema/index.ts') },
    { find: /^@sigcurve\/stat-core\/src\//, replacement: path.join(source, 'packages/stat-core/src') + '/' },
    { find: /^@sigcurve\/stat-data$/, replacement: path.join(source, 'packages/stat-data/src/index.ts') },
    { find: /^@sigcurve\/web\//, replacement: path.join(source, 'apps/web/src') + '/' },
  ],
  plugin: localize({
    name: 'SigCurve', source, ui: words('sigcurve.zh.json'), engineWords: words('sigcurve.engine.zh.json'), engine: ENGINE, patches: PATCHES,
    terms: { match: (file, code) => TERMS.test(file) && TERM.test(code), module: path.join(here, 'terms.ts') },
  }),
});
