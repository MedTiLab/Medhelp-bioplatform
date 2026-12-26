// Run after node app/build.mjs. Each run gets a fresh Chrome profile and a loopback-only preview.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import { preview } from '../vendor/packages/sigcurve/node_modules/vite/dist/node/index.js';
import { TOOLS, SHOWN, RETIRED } from '../app/shared/tools.ts';

const root = path.dirname(import.meta.dirname), output = path.join(root, 'test-results/previews');
await mkdir(output, { recursive: true });
const server = await preview({
  configFile: false, root: path.join(root, 'app'), build: { outDir: path.join(root, 'dist/app') },
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
});
let browser;
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1512, height: 950 }, locale: 'zh-CN', serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const errors = new Set();
  page.on('pageerror', e => errors.add(e.message));
  page.on('console', m => {
    // The original tools probe optional desktop companions on startup.
    if (m.type() === 'error' && !/^WebSocket connection to 'ws:\/\/127\.0\.0\.1:478[2345]1\/' failed:/.test(m.text())) errors.add(m.text());
  });
  await page.addInitScript(()=>{
    if(window===top)localStorage.setItem('bioplatform:agent',JSON.stringify({mode:'commands',access:'confirm',provider:'local',model:'',baseUrl:'http://127.0.0.1:1234/v1'}));
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.add('外部请求 ' + url.origin);
    return route.abort();
  });

  const frame = page.frameLocator('iframe:not([inert])');
  const panel = page.locator('.bp-home'), search = panel.getByRole('searchbox');
  const back = page.getByRole('button',{ name:'返回首页', exact:true });
  const rows = panel.locator('button[data-tool]:visible');
  const assistant = page.locator('.ask');
  const list = title => panel.locator('.bp-links button').filter({hasText:title}).click();
  const shown = () => rows.evaluateAll(list => list.map(row => row.dataset.tool));
  const listed = place => SHOWN.filter(t => t.place === place).map(t => t.id);
  const open = id => panel.locator('[data-tool="'+id+'"]').click();
  async function current(id, theme) {
    await frame.locator('html[data-bp-tool="'+id+'"][data-bp-theme="'+theme+'"]').waitFor({state:'attached'});
    const app = TOOLS.find(tool => tool.id === id).app;
    await assistant.locator('textarea[aria-label="让助手操作 ' + app + '"]').waitFor({ state: 'attached' });
    await back.waitFor();
    assert.deepEqual(await back.boundingBox(),{ x:8, y:5.5, width:62, height:28 });
    assert.equal(await assistant.evaluate(el => getComputedStyle(el).colorScheme), theme);
    assert.deepEqual(await page.locator('.ask').evaluate(el => [el.offsetTop, el.offsetWidth, innerWidth - el.getBoundingClientRect().right]), [40, 340, 0]);
  }
  async function capture(file) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(output, file + '.png'), animations: 'disabled' });
  }

  await page.goto(origin + '/?theme=light');
  await search.waitFor();
  assert.equal(await page.locator('.pages iframe').count(), 0);
  assert.deepEqual([listed('home').length, listed('more').length, TOOLS.length, RETIRED.length], [11, 2, 13, 17]);
  const firstTools = ['figsmith','biosketcher'];
  assert.deepEqual(await shown(), [...firstTools, ...listed('home').filter(id=>!firstTools.includes(id))]);
  const firstRow = () => panel.locator('.bp-card').evaluateAll(cards =>
    cards.filter(card => card.offsetTop === cards[0].offsetTop).map(card => card.querySelector('[data-tool]').dataset.tool));
  assert.deepEqual(await firstRow(), firstTools);
  await capture('home-light');
  await panel.locator('.bp-rest').click();
  assert.deepEqual(await shown(), listed('more'));
  await capture('more-light');
  await search.fill('sigcurve'); // either list searches both
  assert.deepEqual(await shown(), ['sigcurve']);
  for (const tool of RETIRED) {
    await search.fill(tool.app);
    assert.ok(!(await shown()).includes(tool.id), tool.id + ' 不应再显示');
  }
  await search.fill('');
  await list('常用工具');
  await panel.getByRole('button',{name:'收藏统计',exact:true}).click();
  await panel.locator('.bp-links button').filter({hasText:'我的收藏'}).click();
  assert.equal(await rows.count(),1);
  await open('sigcurve');
  await current('sigcurve','light');
  await assistant.locator('.card').waitFor();
  await capture('tool-light');
  await page.keyboard.press('Meta+k');
  await frame.getByTestId('command-palette-input').waitFor();
  await page.keyboard.press('Escape');
  await frame.getByTestId('command-palette-input').waitFor({ state: 'hidden' });
  const first = await page.locator('iframe:not([inert])').elementHandle();
  await assistant.getByRole('textbox').fill('未发送的内容');
  await back.click();
  await search.waitFor();
  assert.equal(await rows.count(),1);
  await list('常用工具');
  await page.keyboard.press('Meta+k');
  assert.ok(await search.evaluate(el=>document.activeElement===el));
  await search.fill('fLoWcYtO');
  assert.equal(await rows.count(), 1);
  await search.press('Enter');
  await current('flowcyto','light');
  await frame.locator('[data-theme=light]').first().waitFor();
  await frame.locator('[data-testid=theme-toggle]:visible').first().click();
  await frame.locator('[data-theme=dark]').first().waitFor();
  await current('flowcyto','dark');
  await assistant.locator('.card').waitFor();
  await capture('tool-dark');
  await back.click();
  assert.equal(await search.inputValue(),'fLoWcYtO');
  await page.keyboard.press('Escape');
  await capture('home-dark');
  await search.fill('显微图像');
  await open('pixelogy');
  await current('pixelogy','dark');
  await page.setViewportSize({ width: 1180, height: 820 });
  await back.click();
  await panel.locator('.bp-links button').filter({hasText:'最近使用'}).click();
  assert.deepEqual(await shown(), ['pixelogy','flowcyto','sigcurve']);
  await open('sigcurve');
  await current('sigcurve','dark');
  assert.equal(await assistant.getByRole('textbox').inputValue(),'未发送的内容');
  assert.equal(await first.evaluate(el=>el.isConnected && !el.inert),true);
  assert.equal(await page.locator('.pages iframe').count(), 3);
  await page.locator('.bp-bar').getByRole('button',{name:'切换到浅色'}).click();
  await current('sigcurve','light');
  await frame.locator('[data-theme=light]').first().waitFor();
  // Closing the panel holds for every tool, also for one that was opened before.
  await page.getByRole('button',{name:'收起助手'}).click();
  await assistant.waitFor({ state:'hidden' });
  await back.click();
  await search.fill('flowcyto');
  await open('flowcyto');
  await frame.locator('html[data-bp-tool=flowcyto]').waitFor({ state:'attached' });
  await assistant.waitFor({ state:'hidden' });
  await page.getByRole('button',{name:'打开助手'}).click();
  await assistant.waitFor();
  await back.click();
  await search.fill('');
  await list('常用工具');
  await open('sigcurve');
  await assistant.waitFor();
  await back.click();
  await page.setViewportSize({ width: 1512, height: 520 }); // short enough that the list scrolls
  await list('常用工具');
  await open('blotfigure');
  await current('blotfigure','light');
  await back.click();
  const scroll = await panel.locator('main').evaluate(el=>el.scrollTop);
  assert.ok(scroll > 0);
  await panel.locator('.bp-mode button').last().click();
  await open('blotfigure');
  await current('blotfigure','dark');
  await assistant.getByRole('textbox').fill('浅色模式');
  await assistant.getByRole('textbox').press('Enter');
  await assistant.getByRole('button',{name:'确认执行',exact:true}).click();
  await current('blotfigure','light');
  await back.click();
  assert.equal(await panel.locator('main').evaluate(el=>el.scrollTop),scroll);
  await page.reload();
  await panel.locator('.bp-mode [aria-pressed=true]').filter({hasText:'浅色'}).waitFor();
  await panel.getByRole('button',{name:'取消收藏统计',exact:true}).waitFor();
  await page.setViewportSize({ width: 1512, height: 950 });
  await open('sigcurve');
  await current('sigcurve','light');
  await assistant.getByRole('textbox').fill('打开分子');
  await assistant.getByRole('textbox').press('Enter');
  await assistant.getByText('“分子”（Ketcher）已移除，可以改用“化学”。').waitFor();
  await assistant.getByRole('textbox').fill('');
  await back.click();
  await page.setViewportSize({ width:390, height:844 });
  assert.deepEqual((await shown()).slice(0,2), firstTools);
  assert.deepEqual(await firstRow(), ['figsmith']);
  await panel.getByRole('button',{name:'展开导航'}).click();
  await panel.locator('.bp-mode button').last().click();
  await panel.getByRole('button',{name:'收起导航'}).click({position:{x:350,y:410}});
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=innerWidth));
  assert.equal(await page.evaluate(()=>localStorage.getItem('bioplatform:theme')),'dark');
  await page.goto(origin+'/?tool=sigcurve');
  await current('sigcurve','dark');
  await back.click();
  await search.waitFor();
  assert.deepEqual([...errors], [], '页面、控制台或网络异常');
  console.log('已检查首页、更多、已移除的工具、搜索、收藏、最近使用、原快捷键、主题联动、返回、工作区保留与窄屏。');
} finally {
  await browser?.close();
  await server.close();
}
