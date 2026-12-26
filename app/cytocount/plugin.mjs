import path from 'node:path';
import { readFileSync } from 'node:fs';
import { localize } from '../i18n/localize.mjs';

const ui = JSON.parse(readFileSync(new URL('../i18n/cytocount.zh.json', import.meta.url)));
const patches = {
  'app.js': [
    [/if \("serviceWorker" in navigator && !window\.__OSI_HOST__\) \{\s*navigator\.serviceWorker\.register\("\.\/sw\.js"\)\.catch\(\(\) => \{\}\);\s*\}/, ''],
    [/problems\[0\]\.startsWith\("Could not open"\)/, 'problems[0].startsWith("无法打开")'],
    [/err\.message\.startsWith\("Could not open"\)/, 'err.message.startsWith("无法打开")'],
    [/\? "Manual" : "Estimated"/, '? "手动" : "Estimated"'],
    [/\$\{d\.title\}/, '${bpDemo[d.name] ?? d.title}'],
    [/(?=function populateDemoMenu\()/, `const bpDemo = {
      standard_10x: "标准 10×（存活率 80%）", clumped_doublets: "双细胞团", low_viability: "低存活率（约 30%）",
      blank_control: "空白对照（0 个细胞）", full_3x3_grid: "4× 完整 3×3 mm 网格"
    };\n`],
    [/async function triggerExport\(kind\) \{/, `
      $("#exportMenuBtn").bpCsv = async kind => {
        let file;
        await triggerExport(kind, (blob,name) => { file = new File([blob],name); });
        return file;
      };
      async function triggerExport(kind, writeCsv = triggerDownload) {`],
    [/triggerDownload\((?=new Blob\(\[csv\].*\$\{stem\}_summary)/, 'writeCsv('],
    [/triggerDownload\((?=new Blob\(\[csv\].*\$\{stem\}_cells)/, 'writeCsv('],
  ],
};

export function cytocount(folder) {
  const source = path.join(folder, 'web');
  return {
    kind: 'static', id: 'cytocount', source,
    notices: { LICENSE: path.join(folder, 'LICENSE') },
    files: ['app.js','db.js','export.js','styles.css','index.html','icon.svg','manifest.json',
      ...['bench-assist','cv-core','fl-compensation','fluorescence','focus-stack','lab-math','tiff-decoder','worker'].map(f => 'engine/' + f + '.js')],
    ignore: file => !['app.js','index.html'].includes(file),
    plugin: localize({ name:'CytoCount', source, uiDir:'.', tailwind:false, ui, patches }),
    bridge: path.join(import.meta.dirname, 'bridge.ts'),
    page(html) {
      const logo = /<div class="brand">\s*<img [^>]*>\s*<span class="brand-title">CytoCount<\/span>\s*<\/div>/g;
      if (html.match(logo)?.length !== 1) throw new Error('CytoCount 的标志位置变了');
      return html.replace(logo, '<bp-tools current="cytocount"></bp-tools>').replace('</head>', `<style>
        bp-tools {
          --ink:var(--text); --mute:var(--text-muted); --edge:var(--border-strong);
          --elev:var(--surface); --line:var(--border); --hover-bg:var(--surface-hover);
        }
        bp-tools + .divider-v { display:none; }
        .topbar-left { min-width: 0; }
        .sample-title-input { min-width: 52px; }
      </style></head>`);
    },
  };
}
