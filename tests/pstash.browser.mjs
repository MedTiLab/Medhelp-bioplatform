import {localCommands} from './static-browser.mjs';
// Shell navigation only. No model, credentials or imported data are used.
import {chromium} from '../vendor/packages/sigcurve/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import {ask} from './static-browser.mjs';
const browser=await chromium.launch({channel:'chrome'});
try {
  const origin=process.env.BP_BASE??'http://127.0.0.1:5281';
  const page=await browser.newPage({viewport:{width:1512,height:900}});
  const errors=[];
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():(errors.push(r.request().url()),r.abort()));
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await localCommands(page);
  await page.goto(origin+'/?tool=pstash');
  const f=page.frameLocator('iframe:not([inert])');
  await f.getByRole('button',{name:/Skip tour|跳过导览/}).click();
  await ask(page,'打开命令面板');
  const commands=f.locator('[aria-label="Command Palette"],[aria-label="命令面板"]');
  await commands.first().waitFor();
  await commands.first().press('Escape');
  await commands.first().waitFor({state:'hidden'});
  const panel=async name=>{
    await page.locator('.ask [aria-label="更多"]').click();
    await page.getByRole('menuitem',{name,exact:true}).click();
  };
  await panel('pStash Copilot');
  const sidebar=f.locator('[aria-label="Close AI Sidebar"],[aria-label="关闭 AI 侧栏"]');
  await sidebar.click();
  await panel('行内 AI');
  await f.locator('[aria-label="Close Inline AI"],[aria-label="关闭行内 AI"]').click();
  assert.deepEqual(errors,[]);
  console.log('命令面板、侧栏和行内 AI 均可打开和关闭。');
} finally {await browser.close()}
