import {localize} from '../i18n/localize.mjs';
import path from 'node:path';
import ui from '../i18n/biosketcher.zh.json' with {type:'json'};
// Search chips fill the input with English index terms. Translate only
// the button text, preserving the original term used by the click handler.
const chips = {cell:'细胞',virus:'病毒',bacteria:'细菌',antibody:'抗体',mouse:'小鼠',pipette:'移液器',tube:'试管',organ:'器官',neuron:'神经元'};
const topics = {'Cells':'细胞','Immune system':'免疫系统','Microbes & viruses':'微生物与病毒','Proteins & molecules':'蛋白质与分子','DNA, RNA & genes':'DNA、RNA 与基因','Organelles & membranes':'细胞器与膜','Anatomy & organs':'解剖与器官','Animals':'动物','Plants & fungi':'植物与真菌','Lab equipment':'实验设备','Methods & experiments':'方法与实验','Chemistry':'化学','Medicine & health':'医学与健康','People':'人物','Data & computing':'数据与计算','Symbols & signs':'符号与标志','Other':'其他'};
export const biosketcher=source=>({id:'biosketcher',source,kind:'static',
  files:['index.html','css','favicon.svg','js','library','vendor','gallery','manifest.webmanifest','icon-192.png','icon-512.png','figure.schema.json','THIRD_PARTY.md'],
  plugin:localize({name:'BioSketcher',source,ui,uiDir:'js',tailwind:false,patches:{
    // The example link must never overwrite an existing autosaved drawing.
    // The original compiler owns routing, arrowheads and Fabric attachments.
    // For an append, resolve endpoints against existing native objects too.
    'js/spec.js':[
      [/function compile\(lib, source, editor\)/,'function compile(lib, source, editor, existing)'],
      [/objects\.length && objects\.length <= 400/,'(objects.length || (existing && connections.length)) && objects.length <= 400'],
      [/const nodes = new Map\(\), output = \[\];/,'const nodes = new Map(existing), output = [];'],
      [/arrow\.uid = 'edge:' \+ i;/,"arrow.uid = 'edge:' + (existing ? crypto.randomUUID() : i);"]
    ],
    'js/app.js':[
      [/import \{ initCode \} from '\.\/spec\.js';/, `import { initCode, compile } from './spec.js';
import { replaceFigure } from './workspace.js';`],
      // Prepare a complete set of native objects off the live canvas. No layer deserialization.
      [/initCode\(app\);/, `initCode(app);
  app.compileSketch = (source, existing) => compile(lib, source, undefined, existing);
  app.replaceSketch = ({ artboard, objects, title }) => replaceFigure(app, artboard, objects, title);
  app.previewSketch = scale => toPNG(editor, { scale });`],
      [/if \(params\.get\('template'\)\) await app\.loadTemplate\(params\.get\('template'\)\);/,
        `if (params.get('template')) await app.loadTemplate(params.get('template'));
  else if (params.get('example') === 'cell' && !saved?.data?.canvas?.objects?.length && !editor.canvas.getObjects().length)
    await app.loadTemplate('cell');`]
    ],
    // Only publish the built-in, non-interactive templates. No arbitrary gallery URLs.
    'js/templates.js':[
      [/export function initTemplatesPanel\(app\) \{/, `export function initTemplatesPanel(app) {
  app.starterTemplates = TEMPLATES.map(({ id, name }) => ({ id, name }));`]
    ],
    // Don't offer to draw the example still in the editor while a chosen CSV is loading.
    'js/csv.js':[
      [/if \(file\.files\[0\]\) source\.value = await file\.files\[0\]\.text\(\);/, `if (!file.files[0]) return;
        source.disabled = true;
        try { source.value = await file.files[0].text(); }
        catch { source.value = ''; body.querySelector('.error').textContent = '无法读取所选 CSV。'; }
        finally { source.disabled = false; source.dispatchEvent(new Event('change',{bubbles:true})); }`],
    ],
    'js/panels.js':[
      [/\{ class: 'chip' \}, label\)/, `{ class: 'chip' }, (${JSON.stringify(chips)})[label] ?? label)`],
      [/\$\{name\} \(\$\{lib\.topicCounts/, '${('+JSON.stringify(topics)+')[name] ?? name} (${lib.topicCounts']
    ],
    'js/offline.js':[[/navigator\.serviceWorker\?\.register\('\.\/sw\.js'\)\.catch\(\(\) => null\)/,'null'],
    [/'Offline access needs HTTPS or localhost and service workers\.'/,"'图标库和编辑器均已在本机，无需另行缓存。'"]]},
    leave:{'js/export.js':true,'js/project.js':true,'js/spec.js':true,'js/csv.js':true}}),
  ignore:f=>!f.startsWith('js/') && f!=='index.html',bridge:path.join(import.meta.dirname,'bridge.ts'),
  page:html=>html.replace(/<div class="brand">.*?<\/div>/,'<bp-tools current="biosketcher"></bp-tools>')
});
