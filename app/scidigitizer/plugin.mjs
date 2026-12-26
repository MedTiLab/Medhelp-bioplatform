import path from 'node:path';
import { readFileSync } from 'node:fs';
import { localize } from '../i18n/localize.mjs';

const pdf = 'experiments/pdf-vector';
const files = [
  'index.html', 'LICENSE', 'styles.css', 'src', 'images/fig1.png', 'dist/app-file.js',
  ...['index.html', 'app.mjs', 'file-import.mjs', 'geometry.mjs', 'markers.mjs', 'outline.mjs',
    'project.mjs', 'tick-snap.mjs', 'workbench.mjs', 'styles.css', 'workbench.css', 'pdf-runtime']
    .map(name => pdf + '/' + name),
];

// Both workspaces keep their export code. The alternate writer captures the exact
// filename and bytes and returns false to suppress the upstream "saved" toast.
const capture = (selector, method) => `$("${selector}").bpCsv = async () => {
  let file;
  await ${method}("csv", (data, ...metadata) => {
    file = new File([data], metadata.at(-1), { type: "text/csv" });
    return false;
  });
  return file;
};\n`;
const patches = {
  'src/i18n.js': [[/const defaultLanguage = "en";/, 'const defaultLanguage = "zh";']],
  'src/app.js': [
    [/async function exportDelimitedCurves\(format\)/, capture('#export-csv', 'exportDelimitedCurves') +
      'async function exportDelimitedCurves(format, write = downloadBlob)'],
    [/const saved = await downloadBlob\((?=`\$\{content\})/, 'const saved = await write('],
  ],
  [pdf + '/app.mjs']: [
    // Reuse the native crop operation, including its subplot limit and page memory.
    [/(?=  if \(panels\.size>=MAX_PANELS\) \{)/, `  bpSelectArea(area);
});
$("crop").bpFullPage = () => {
  if (viewport && !$("crop").disabled) bpSelectArea(bounds([0,0],[viewport.width,viewport.height]));
};
function bpSelectArea(area) {
`],
    [/\}\);\n(?=function cancelPointer)/, '}\n'],
    [/function savedLanguage\(\) \{[\s\S]*?\n\}/, `function savedLanguage() {
      try { return localStorage.getItem(languageKey) === "en" ? "en" : "zh"; }
      catch { return "zh"; }
    }`],
    [/async function save\(kind\)/, capture('csv', 'save') + 'async function save(kind, write = download)'],
    [/if \(!await download\(new Blob\(\[content\]/, 'if (!await write(new Blob([content]'],
  ],
};

function page(html) {
  if (html.includes('data-static-pdf')) return html;
  const mark = '<div class="brand-mark" aria-hidden="true">S</div>';
  if (html.split(mark).length !== 2) throw new Error('SciDigitizer 标志的位置变了');
  const css = readFileSync(new URL('./layout.css', import.meta.url), 'utf8');
  return html.replace(mark, '<bp-tools current="scidigitizer" data-i18n-skip></bp-tools>')
    .replace('</head>', '<style>' + css + '</style></head>');
}

export const scidigitizer = source => ({
  kind: 'static', id: 'scidigitizer', source, files, page,
  bridge: path.join(import.meta.dirname, 'bridge.ts'),
  plugin: localize({ name: 'SciDigitizer', source, uiDir: '.', tailwind: false, patches }),
});
