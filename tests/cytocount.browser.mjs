import assert from 'node:assert/strict';
import { compare, ask, toStatistics } from './static-browser.mjs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
const source = JSON.parse(readFileSync(new URL('../sources.lock.json', import.meta.url))).CytoCount;
await compare('cytocount', path.resolve(import.meta.dirname, '../reference', source.folder, 'web'), async ({ app, save, capture, integrated, page, downloads }) => {
  await app.locator('#loadDefaultDemoBtn').waitFor();
  await capture('start');
  for (const [mode, demo] of [['brightfield','loadDefaultDemoBtn'], ['fluorescence','loadFluorDemoBtn']]) {
    await app.locator('[data-mode-set="' + mode + '"]').click();
    await app.locator('#' + demo).click();
    await app.locator('#exportMenuBtn:enabled').waitFor();
    await app.locator('#analyzingOverlay').waitFor({ state: 'hidden' });
    await capture(mode);
    if (integrated) {
      const results = await ask(page, '结果');
      assert.ok(results.includes(await app.locator('#concValue').textContent()));
    }
    for (const kind of ['summary','detections','png','pdf']) {
      await app.locator('#exportMenuBtn').click();
      await save(mode + '-' + kind, () => app.locator('[data-export="' + kind + '"]').click());
      if (integrated && ['summary','detections'].includes(kind)) {
        const sent = await app.locator('#exportMenuBtn').evaluate(async (b,kind) => Array.from(new Uint8Array(await (await b.bpCsv(kind)).arrayBuffer())), kind);
        assert.ok(Buffer.from(sent).equals(downloads[mode + '-' + kind]));
      }
    }
  }
  await app.locator('#historyBtn').click();
  await capture('history');
  await app.locator('#closeHistoryBtn').click();
  if (integrated) {
    await toStatistics(page, 'fluorescence_sample_summary.csv');
    await capture('handoff');
  }
});
