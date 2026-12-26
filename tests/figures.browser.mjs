import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { compare, ask } from './static-browser.mjs';

const lock = JSON.parse(readFileSync(new URL('../sources.lock.json', import.meta.url)));
for (const name of ['GelFigure','BlotFigure']) {
  const id = name.toLowerCase(), blot = id === 'blotfigure';
  if (process.env.FIGURE && process.env.FIGURE !== id) continue;
  await compare(id, path.resolve(import.meta.dirname, '../reference', lock[name].folder), async ({ app, page, integrated, capture, save, downloads }) => {
    const $ = selector => app.locator(selector);
    page.setDefaultTimeout(60000);
    await $('#btnDemo').waitFor();
    await capture('start');
    // The blot tool uses random IDs for imported images, membranes and regions.
    // Give both pages the same ID stream for these fixtures only.
    if (blot) await $('body').evaluate(() => {
      let seed = 12345;
      Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    });
    await $('#btnDemo').click();
    if (blot) {
      await $('#galleryDone').waitFor();
      await $('#tourOk').click();
      await capture('gallery');
      await $('#galleryDone').click();
      await $('#next2').waitFor();
      await $('#pieceList .pc-blot').nth(1).click();
      await $('#pieceList .pc-blot').first().click();
      await $('#next2').click();
      await $('#secRows.open').waitFor();
    }
    await $('#preview svg').first().waitFor();
    await $('#busy').waitFor({state:'hidden'});
    await capture('preview');
    if (integrated) {
      const reply = await ask(page, '结果');
      assert.ok(reply.includes(blot ? '5 行' : 'demo_gel.tif'),reply);
    }
    for (const kind of ['SVG','PNG','TIFF','PPTX','Log',...blot ? [] : ['Original','Uncropped']]) {
      await save(kind, async () => {
        await $('#btn' + kind).evaluate(button => button.click());
        if (await $('#pfGo').isVisible()) await $('#pfGo').click();
      });
    }
    if (!integrated) return;
    for (const width of [1180,1280,1512,1920]) {
      await page.setViewportSize({width,height:900});
      await capture(String(width));
      const overlap = await $('.topbar').evaluate(el => {
        const buttons = [...el.querySelectorAll('bp-tools,button,label.chip')].filter(
          button=>button.getClientRects().length && !button.closest('.menu'));
        const seen = buttons.map(b=>b.getBoundingClientRect());
        return buttons.filter((b,i)=>seen[i].left < 0 || seen[i].right > innerWidth + 1 ||
          seen.some((r,j)=>j < i && r.left < seen[i].right - 1 && r.right > seen[i].left + 1 &&
            r.top < seen[i].bottom - 1 && r.bottom > seen[i].top + 1)).map(b=>b.id||b.className);
      });
      assert.deepEqual(overlap, [], id+' '+width+' '+overlap);
    }
    const src = await $('#btnSVG').evaluate(async button => {
      const output = button.bpSVG();
      if (!document.getElementById('preflightDlg').classList.contains('hidden')) document.getElementById('pfGo').click();
      return (await output).text();
    });
    assert.ok(Buffer.from(src).equals(downloads.SVG));
    page.once('dialog', d => d.dismiss());
    assert.match(await ask(page, '送到组图'), /取消/);
    page.once('dialog', d => d.accept());
    const sent = ask(page, '送到组图');
    await Promise.race([sent, $('#pfGo').waitFor()]);
    if (await $('#pfGo').isVisible()) await $('#pfGo').click();
    assert.match(await sent, /已放入组图画板.*\.svg/);
    await page.frameLocator('iframe[title="组图"]:not([inert])').getByTestId('stage').waitFor();
    const board = page.frames().find(f=>f.url().includes('/figsmith/index.html'));
    assert.ok(await board.evaluate(()=>Object.values(window.__figsmith.doc().nodes).some(n=>n.type==='icon')));
    await capture('figsmith');
  });
}
