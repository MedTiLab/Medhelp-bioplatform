// Run explicitly after a build. Compare the upstream sample and generated PDF against the platform.
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { compare, ask, toStatistics } from './static-browser.mjs';
import { regressionPdf, mainCrop } from '../reference/scidigitizer/experiments/pdf-vector/fixture-pdf.mjs';

const root = path.dirname(import.meta.dirname), source = path.join(root, 'reference/scidigitizer');
const sample = await readFile(path.join(source, 'images/fig1.png'));

await compare('scidigitizer', source, async ({ integrated, app, capture, page, save, downloads }) => {
  const pdf = app.frameLocator('#experimental-pdf-view');
  const click = loc => loc.evaluate(el => el.click());
  await app.locator('#pdf-home-import').waitFor();
  if (!integrated) await app.locator('[data-language=zh]').click();
  assert.equal(await app.locator('html').getAttribute('lang'), 'zh-CN');
  await capture('home');
  await app.locator('#workbench-file').setInputFiles({ name: 'Region 1.png', mimeType: 'image/png', buffer: sample });
  await app.locator('#workspace-title').filter({ hasText: 'Region 1.png' }).waitFor();
  await app.locator('#plot-canvas').evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const [id, value] of Object.entries({
      'x-value-1': 0, 'x-value-2': 8, 'y-value-1': 7, 'y-value-2': 1,
      'x-label': 'k', 'y-label': 'W', 'series-label': 'Region 1',
    })) {
      const field = el.ownerDocument.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  const canvas = app.locator('#plot-canvas');
  async function pick(x, y) {
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + x * box.width / 578, box.y + y * box.height / 450);
  }
  for (const [id, x, y] of [['x-1',75,324], ['x-2',546,324], ['y-1',75,31], ['y-2',75,324]]) {
    await click(app.locator('#pick-' + id));
    await pick(x, y);
  }
  await app.locator('#extraction-mode').evaluate(el => {
    el.value = 'manual'; el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await pick(220, 280); await pick(340, 200);
  await app.locator('#export-csv:enabled').waitFor({ state: 'attached' });
  await capture('raster');
  if (integrated) {
    assert.match(await ask(page, '当前文件'), /Region 1.png/);
    assert.match(await ask(page, '提取结果'), /数据点 2/);
  }
  for (const id of ['export-csv', 'export-txt', 'export-project', 'export-overlay']) await save(id, () => click(app.locator('#' + id)));
  assert.match(downloads['export-csv'].toString(), /^Region 1,\nk,W\n/);
  await app.locator('#workbench-file').setInputFiles({ name: 'Example.pdf', mimeType: 'application/pdf', buffer: Buffer.from(regressionPdf()) });
  await pdf.locator('#status').filter({ hasText: '第 1 页已加载' }).waitFor();
  const overlay = pdf.locator('#overlay');
  const box = await overlay.boundingBox();
  const [w, h] = await overlay.evaluate(el => [el.viewBox.baseVal.width, el.viewBox.baseVal.height]);
  const move = (x, y) => page.mouse.move(box.x + x * box.width / w, box.y + y * box.height / h);
  await move(mainCrop.left, mainCrop.top);
  await page.mouse.down(); await move(mainCrop.right, mainCrop.bottom); await page.mouse.up();
  await pdf.locator('#candidates input[data-color="#ff8000"][data-origin="outline"]').check();
  await capture('pdf');
  if (integrated) assert.match(await ask(page, '当前文件'), /Example.pdf/);
  for (const id of ['csv', 'csv-details', 'svg']) await save(id, () => click(pdf.locator('#' + id)));
  if (integrated) {
    for (const [frame, id] of [[pdf, 'csv'], [app, 'export-csv']]) {
      const forwarded = await frame.locator('#' + id).evaluate(async b => Array.from(new Uint8Array(await (await b.bpCsv()).arrayBuffer())));
      assert.ok(Buffer.from(forwarded).equals(downloads[id]));
    }
    await app.locator('#experimental-image-mode').click();
    await toStatistics(page, 'Region_1-curves.csv');
    await capture('handoff');
  }
});
