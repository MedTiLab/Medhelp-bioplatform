// Browser comparisons for tools that do not ship a build step. Never serve the repository root.
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
const root = path.dirname(import.meta.dirname);

export async function compare(id, source, run, { width = 1580, height = 1000 } = {}) {
  const output = path.join(root, 'test-results', id);
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  async function exercise(dir, integrated) {
    const label = integrated ? 'app' : 'upstream';
    const server = await preview({ configFile: false, root: path.join(root, 'app'), build: { outDir: dir }, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    const page = await browser.newPage({ viewport: { width: integrated ? width + 340 : width, height }, locale: 'zh-CN', serviceWorkers: 'block' });
    try {
      page.setDefaultTimeout(15000);
      await page.clock.setFixedTime(new Date('2026-12-24T09:00:00Z'));
      const errors = [], downloads = {};
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.route('**/*', route => {
        if (new URL(route.request().url()).origin === origin) return route.continue();
        errors.push('外部请求 ' + route.request().url());
        return route.abort();
      });
      const app = integrated ? page.frameLocator('iframe[src*="/' + id + '/"]') : page;
      const capture = name => page.screenshot({ path: path.join(output, label + '-' + name + '.png'), animations: 'disabled' });
      async function save(key, action) {
        const result = page.waitForEvent('download');
        await action();
        const file = await result;
        const bytes = await readFile(await file.path());
        assert.ok(bytes.length > 0);
        downloads[key] = bytes;
        console.log(label, file.suggestedFilename(), bytes.length);
        return bytes;
      }
      if(integrated)await localCommands(page);
      await page.goto(origin + (integrated ? '/?tool=' + id : '/'));
      if (integrated) await page.locator('.ask').waitFor();
      await run({ integrated, page, app, save, capture, downloads });
      assert.deepEqual(errors, []);
      return downloads;
    } finally {
      await page.close();
      await server.close();
    }
  }
  try {
    const original = await exercise(source, false);
    if (!process.argv.includes('--original')) {
      const actual = await exercise(path.join(root, 'dist/app'), true);
      for (const key of Object.keys(original)) assert.ok(actual[key].equals(original[key]), id + ' 导出不一致 ' + key);
      console.log(id + ' 的已测导出逐字节相同。');
    }
  } finally {
    await browser.close();
  }
}

// Legacy tool regressions exercise the offline command parser explicitly.
// The separate Pi and MCP suites run the default agent and the shared bridge.
export async function localCommands(page) {
  await page.addInitScript(()=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({mode:'commands',access:'confirm',provider:'local',model:'',baseUrl:'http://127.0.0.1:1234/v1'}));
  });
}
export async function ask(page, text) {
  const input = page.locator('.ask form textarea'), turns = page.locator('.ask .turn');
  const n = await turns.count();
  const source = new URL(page.url()).searchParams.get('tool');
  await input.fill(text);
  await input.press('Enter');
  if (/^送到/.test(text)) {
    // A cancelled transfer replies in the source conversation. An accepted
    // one displays the receiving tool's own notice, outside its transcript.
    await page.waitForFunction(({source,n}) =>
      new URL(location.href).searchParams.get('tool') !== source ||
      !!document.querySelectorAll('.ask .turn')[n]?.querySelector('.chat-reply'), {source,n});
    if (new URL(page.url()).searchParams.get('tool') !== source)
      return page.locator('.ask .chat-arrival[role=status]').innerText();
  }
  return turns.nth(n).locator('p').last().innerText();
}
export async function toStatistics(page, filename) {
  page.once('dialog', d => d.dismiss());
  assert.match(await ask(page, '送到统计'), /取消/);
  page.once('dialog', d => d.accept());
  const reply = await ask(page, '送到统计');
  assert.ok(reply.includes(filename) && reply.includes('导入预览'), reply);
  const target = page.frameLocator('iframe[title="统计"]:not([inert])');
  await target.getByText(filename, { exact: false }).first().waitFor();
}
