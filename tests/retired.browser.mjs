// Run against a fresh build, optionally with BP_BASE set to a running local preview.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import { serveOptions } from '../app/preview.mjs';
import { RETIRED, TOOLS, retiredMessage } from '../app/shared/tools.ts';
import installed from '../app/shared/installed.json' with { type: 'json' };

const oldIds = [
  'ketcher', 'scicompose', 'graphicwalker', 'jupyterlite', 'piximi', 'ohif', 'vosviewer',
  'escher', 'peerreview', 'phylotree', 'igv', 'kana', 'morpheus', 'rawgraphs', 'plateeditor', 'nmrium', 'asreview',
].sort();
assert.deepEqual(RETIRED.map(t => t.id).sort(), oldIds);
assert.deepEqual(TOOLS.map(t => t.id).sort(), Object.keys(installed).sort());
assert.equal(TOOLS.length, 13);
for (const id of oldIds) assert.equal(Object.hasOwn(installed, id), false, id);

const server = process.env.BP_BASE ? null : await preview(serveOptions(0, path.resolve(import.meta.dirname, '../dist/app')));
let browser;
try {
  const origin = process.env.BP_BASE ?? 'http://127.0.0.1:' + server.httpServer.address().port;
  const readerApi = await fetch(origin + '/asreview/api/dataset_readers', {redirect:'manual'});
  assert.equal(readerApi.status, 404, '已移除的文献筛选接口仍可访问');
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage({serviceWorkers:'block', locale:'zh-CN'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(()=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({mode:'commands',access:'confirm',provider:'local',model:'',baseUrl:'http://127.0.0.1:1234/v1'}));
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push('外部请求 ' + url.origin);
    return route.abort();
  });
  await page.addInitScript(ids => {
    for (const key of ['recent', 'favorites']) localStorage.setItem('bioplatform:' + key, JSON.stringify([...ids, 'sigcurve']));
  }, oldIds);
  const home = page.locator('.bp-home');
  const search = home.getByRole('searchbox');
  for (const { id, app } of RETIRED) {
    await page.goto(origin + '/?tool=' + id);
    await search.waitFor();
    assert.equal(await page.locator('iframe').count(), 0, id);
    await search.fill(app);
    assert.equal(await home.locator('[data-tool="' + id + '"]').count(), 0, id);
    const status = await page.evaluate(async id => {
      const response = await fetch('/' + id + '/index.html', {redirect:'manual'});
      return response.status;
    }, id);
    assert.equal(status, 404, id + ' 仍可直达');
    const blocked = await page.evaluate(id => window.bioplatform.open(id).then(() => false, () => true), id);
    assert.equal(blocked, true, id + ' 仍可通过工具接口打开');
  }
  for (const title of ['我的收藏', '最近使用']) {
    await home.locator('.bp-links button').filter({hasText:title}).click();
    assert.deepEqual(await home.locator('[data-tool]').evaluateAll(rows => rows.map(row => row.dataset.tool)), ['sigcurve']);
  }
  await home.locator('[data-tool="sigcurve"]').click();
  const input = page.locator('.ask form textarea');
  await input.waitFor();
  const requests=[];
  await page.route('**/__bp/pi', route=>{requests.push(route.request().url());return route.abort();});
  for (const pi of [false,true]) {
    if(pi){
      await page.locator('.ask [aria-label=更多]').click();
      await page.getByRole('menuitem',{name:'助手设置'}).click();
      await page.getByRole('button',{name:'Pi 智能体'}).click();
      await page.getByRole('button',{name:'保存设置'}).click();
    }
    for (const { id, name, app } of RETIRED) {
      const expected = retiredMessage(name);
      assert.match(expected, /已移除/);
      assert.equal(retiredMessage(id), expected);
      assert.equal(retiredMessage(app), expected);
      await input.fill(pi?'请切换到'+app:'打开'+name);
      await input.press('Enter');
      const turn = page.locator('.ask .turn').last().filter({hasText:expected});
      await turn.waitFor();
      assert.equal(await turn.locator('button:not(.chat-tools button),a').count(), 0, id);
      assert.equal(new URL(page.url()).searchParams.get('tool'), 'sigcurve', id);
    }
  }
  assert.deepEqual(requests,[]);
  assert.equal(await page.locator('iframe').count(), 1);
  assert.deepEqual(errors, []);
  console.log(oldIds.length, '个已移除工具均无法从旧链接、搜索、收藏、最近使用、助手和工具接口打开。');
} finally {
  await browser?.close();
  await server?.close();
}
