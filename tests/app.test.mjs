import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const words = (name) => JSON.parse(fs.readFileSync(new URL(`../app/i18n/${name}`, import.meta.url), 'utf8'));
const holes = (s) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort();

test('every Chinese sentence only uses values the original has', () => {
  for (const file of ['sigcurve.zh.json', 'sigcurve.engine.zh.json', 'flowcyto.zh.json', 'flowcyto.engine.zh.json', 'pixelogy.zh.json', 'pixelogy.engine.zh.json']) {
    for (const [en, zh] of Object.entries(words(file))) {
      const extra = holes(zh).filter((h) => !holes(en).includes(h));
      assert.deepEqual(extra, [], `${file}: ${en}`);
      assert.ok(zh.trim(), `${file}: ${en} 是空的`);
    }
  }
});

test('internal names are looked up in one spelling', () => {
  for (const file of ['sigcurve.terms.zh.json', 'flowcyto.terms.zh.json', 'pixelogy.terms.zh.json']) {
    for (const key of Object.keys(words(file))) assert.equal(key, key.replace(/[_-]/g, ' ').toLowerCase(), file);
  }
});

test('notifications keep their colour in Chinese', async () => {
  const { toneOf } = await import('../app/sigcurve/tone.ts');
  assert.equal(toneOf('已导出 SVG'), 'success');
  assert.equal(toneOf('导出失败'), 'error');
  assert.equal(toneOf('已撤销'), 'info');
  assert.equal(toneOf('Exported SVG'), null);
});

test('the handbook keeps its markup, links and codes', () => {
  const tags = (s) => (s.match(/<[^>]+>/g) ?? []).sort(), codes = (s) => (s.match(/<code>.*?<\/code>/g) ?? []).filter((c) => !/Click|点击/.test(c)).sort();
  for (const [en, zh] of Object.entries(words('pixelogy.guide.zh.json'))) {
    assert.deepEqual(tags(zh), tags(en), en);
    assert.deepEqual(codes(zh), codes(en), en);
  }
});

test('a page without translations comes back unchanged', async () => {
  const { eachBlock, translatePage } = await import('../app/i18n/page-blocks.mjs');
  const page = '<p>Press <kbd>K</kbd> now.</p>\n<a href="#a"><b>Go</b></a> <a href="#b">Back</a><pre>npm run</pre>';
  assert.equal(eachBlock(page, () => undefined), page);
  assert.equal(translatePage(page, { 'Press <kbd>K</kbd> now.': '按 <kbd>K</kbd>。', Back: '返回', 'npm run': '不该出现' }), '<p>按 <kbd>K</kbd>。</p>\n<a href="#a"><b>Go</b></a> <a href="#b">返回</a><pre>npm run</pre>');
});

test('names that Pixelogy writes into files stay as they are', () => {
  // These are translated only where they are shown; see app/pixelogy/terms.ts.
  for (const name of ['Region 1', 'Lane', 'Nuclei', 'Mean', 'Auto']) assert.equal(words('pixelogy.zh.json')[name], undefined, name);
});
