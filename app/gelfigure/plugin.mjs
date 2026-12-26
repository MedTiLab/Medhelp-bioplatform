import path from 'node:path';
import { localize } from '../i18n/localize.mjs';

// Both projects share their top bar, language switch, preflight and SVG writer.
export function figurePlugin(name, source) {
  const id = name.toLowerCase(), blot = id === 'blotfigure';
  const patches = {
    'js/i18n.js': [[/\(\/\^zh\\b\/i\.test\(navigator\.language \|\| ''\) \? 'zh' : 'en'\)/, "'zh'"]],
    // Keep the offline form and copy action, without an online submission endpoint.
    'js/support-config.js': [[/"feedbackEndpoint":"https:[^"]+"/, '"feedbackEndpoint":""']],
    'js/export.js': [[/function exportSVG\(svg, name\) \{\s*download\(/,
      'function exportSVG(svg, name, write = download) { return write(']],
    [blot ? 'js/wbui.js' : 'js/ui.js']: [[/(?=\$\('btnSVG'\)\.onclick = async)/,
      "$('btnSVG').bpSVG = async () => {\n" +
      (blot ? "if (inQuant() && qState.preview === 'chart') throw new Error('请先切回印迹图预览。');\n" : '') +
      'if (' + (blot ? 'needFigure' : 'needImage') + "() || !(await preflight('svg'))) return;\n" +
      'return G.Export.exportSVG(' + (blot ? "G.BRender.build(false).svg, baseName() + '.svg'" : "App.buildFigure(false).svg, baseName() + '_figure.svg'") +
      ', (blob, name) => new File([blob], name, { type:blob.type }));\n};\n']],
  };
  return {
    kind: 'static', id, source, files: ['index.html','css','js'],
    bridge: path.join(import.meta.dirname, 'bridge.ts'),
    plugin: localize({ name, source, uiDir:'.', tailwind:false, patches }),
    page(html) {
      const brand = '<div class="brand">' + name + '</div>';
      if (html.split(brand).length !== 2) throw new Error(name + ' 的标志位置变了');
      const css = 'bp-tools { --bp-fg:#fff; --bp-bg:#131c29; --bp-muted:#c8d3e0; --bp-line:#ffffff30;' +
        ' --bp-hover:#ffffff17; --bp-accent:#98c0ff; --line:#ffffff20; }' +
        (blot ? `
          .tb-left, .topbar-right { min-width:max-content; }
          .topbar { height:auto; min-height:48px; flex-wrap:wrap; padding-block:6px; }
          @media(max-width:1280px) { .tb-center { order:3; flex:1 0 100%; } }
        ` : '');
      return html.replace(brand, '<bp-tools current="' + id + '"></bp-tools>')
        .replace(/ https:\/\/formsubmit\.co\/ajax\/[^;]+;/, ';')
        .replace('</head>', '<style>' + css + '</style></head>');
    },
  };
}
export const gelfigure = source => figurePlugin('GelFigure', source);
