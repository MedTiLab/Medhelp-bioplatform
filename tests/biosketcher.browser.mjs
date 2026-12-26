import {compare,ask} from './static-browser.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
await compare('biosketcher',path.resolve('reference/biosketcher'),async({app,page,integrated,save})=>{
  await app.locator('#docTitle').waitFor();
  await app.locator('#docTitle').fill('原名 Sample 04');
  await app.locator('#docTitle').press('Tab');
  if(integrated)await ask(page,'查看署名');
  else await app.locator('[data-tab=credits]').click();
  const bytes=await save('json',()=>integrated?ask(page,'保存项目'):app.locator('[data-cmd=save]').first().evaluate(el=>el.click()));
  assert.ok(bytes.toString().includes('原名 Sample 04'));
});
