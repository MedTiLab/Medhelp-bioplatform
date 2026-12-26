import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { localize } from '../app/i18n/localize.mjs';
import { translatePage } from '../app/i18n/page-blocks.mjs';

// A static tool has neither a package.json nor its own Babel.
const source = join(import.meta.dirname, 'no-dependencies');
const make = (options = {}) => localize({ source, name: 'Fixture', tailwind: false, uiDir: '.', ui: {
  '<>|Open': '打开', '<>|save': '保存', '<>|Sample {0}': '样本 {0}', 'view.js|Close': '关闭', 'Close': '关',
}, ...options });
const script = (code, plugin = make(), file = 'view.js') => plugin.transform(code, join(source, file)).code;

test('display assignments and setAttribute keep identifiers, values and arbitrary data intact', () => {
  const code = script(`
    el.textContent = 'Open';
    el.innerText = 'save';
    el.setAttribute('title', 'Close');
    el.setAttribute('aria-label', ok ? 'Open' : 'save');
    el.setAttribute('id', 'Close');
    el.value = 'Close';
    el.title = \`Sample \${sample}\`;
    const name = 'Open';
    document.querySelector("Close");
  `);
  assert.match(code, /textContent = "打开"/);
  assert.match(code, /innerText = "保存"/);
  assert.match(code, /setAttribute\('title', "关闭"\)/);
  assert.match(code, /'aria-label', ok \? "打开" : "保存"/);
  assert.match(code, /setAttribute\('id', 'Close'\)/);
  assert.match(code, /value = 'Close'/);
  assert.match(code, /样本 \$\{sample\}/);
  assert.match(code, /const name = 'Open'/);
  assert.match(code, /querySelector\("Close"\)/);
});

test('compiled JSX recognises children while preserving option values and non-display props', () => {
  const code = script(`
    jsx('div', { children: 'Open', id: 'Close' });
    (0, runtime.jsxs)('div', { children: ['save', value] });
    _jsx('option', { children: 'Close' });
    runtime.jsx('option', { value: 'Close', children: 'Open' });
    const data = { children: 'Open' };
  `, make(), 'file.mjs');
  assert.match(code, /children: "打开",\s+id: 'Close'/);
  assert.match(code, /children: \["保存", value\]/);
  assert.match(code, /value: "Close",\s+children: "关"/);
  assert.match(code, /value: 'Close',\s+children: "打开"/);
  assert.match(code, /children: 'Open'/);
});

test('static options keep their original form values, inline labels and code blocks are distinct', () => {
  const page = `<html lang="en"><select><option disabled>Open</option><option value='Open'>Close</option></select>
<a title='Close'>Open</a><script>const x = '<b title="Close">Open</b>'</script><pre>Open</pre></html>`;
  const translated = translatePage(page, { Open: '打开', Close: '关闭', '@Close': '关' });
  assert.equal(translated, `<html lang="zh-CN"><select><option disabled value="Open">打开</option><option value='Open'>关闭</option></select>
<a title='关'>打开</a><script>const x = '<b title="Close">Open</b>'</script><pre>Open</pre></html>`);
  assert.equal(translatePage('<p>n < 1</p><option>no change', {}), '<p>n < 1</p><option>no change');
  assert.equal(make().translateHtml('<option>Open</option>', 'index.html'), '<option value="Open">打开</option>');
});

test('embedded HTML works in strings and templates, exported code is excluded', () => {
  const code = script(`
    el.innerHTML = '<button title="Close">Open</button>';
    const template = \`<p>Sample \${name}</p><span>Open</span>\`;
    function exportFile() { return '<button>Open</button>'; }
    el.insertAdjacentHTML('beforeend', '<option>Open</option>');
  `, make({ leave: { 'view.js': ['exportFile'] } }));
  assert.match(code, /<button title=\\"关闭\\">打开<\/button>/);
  assert.match(code, /<p>样本 \$\{name\}<\/p><span>打开<\/span>/);
  assert.match(code, /return '<button>Open<\/button>'/);
  assert.match(code, /<option value=\\"Open\\">打开<\/option>/);
  assert.throws(() => script('el.innerHTML = `<p>Item ${n}</p>`;', make({ ui: { 'Item {0}': '项' } })), /占位符/);
});

test('the app directory sets the default UI root and Tailwind source, both may be overridden', () => {
  const p = make({ appDir: 'apps/desktop', uiDir: undefined, tailwind: true });
  assert.match(script('const button = <button>Open</button>', p, 'apps/desktop/src/view.jsx'), /打开/);
  for (const file of ['apps/web/src/demo.js', 'apps/desktop/src/node_modules/module/index.js', '../out.js']) {
    assert.equal(p.transform("el.textContent = 'Open'", join(source, file)), undefined);
  }
  assert.throws(() => p.report(), /样式入口/);
  assert.match(script('@import "tailwindcss";', p, 'apps/desktop/src/index.css'), /apps\/desktop"\)/);
  assert.doesNotThrow(() => p.report());
  assert.doesNotThrow(() => make().report());
});

test('a tool with built-in Chinese can patch a language default without a dictionary', () => {
  const p = make({ ui: undefined, patches: { 'view.js': [[/en/i, 'zh']] } });
  assert.throws(() => p.report(), /没有用上/);
  assert.throws(() => script("const x = 'EN en';", p), /匹配到 2 处/);
  assert.match(script("const x = 'EN';", p), /'zh'/);
  assert.doesNotThrow(() => p.report());
});
