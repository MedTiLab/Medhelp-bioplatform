// Rebuild the offline evidence index without sending more requests to the model.
import {readFile,writeFile,access} from 'node:fs/promises';
import {basename} from 'node:path';
import {SHOWN} from '../app/shared/tools.ts';

const root='test-results/assistant-live';
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const order=['figsmith','biosketcher','pixelogy'];
const tools=[...SHOWN].sort((a,b)=>(order.indexOf(a.id)>>>0)-(order.indexOf(b.id)>>>0));
let passed=0,answers=0,operations=0,local=0,exports=0;
const rows=[];
for(const {id,name,app} of tools){
  const file=root+'/'+id+'/report.json';
  let r;
  try{r=JSON.parse(await readFile(file,'utf8'))}
  catch(error){if(error.code!=='ENOENT')throw error}
  if(!r){rows.push('<p>'+escape(name)+' · 尚未测试</p>');continue}
  if(r.tool!==id||r.sharePage!==false)throw Error('请核对来源和共享状态 '+id);
  const links=[];
  async function link(path,label){
    await access(root+'/'+id+'/'+path);
    links.push('<a href="./'+id+'/'+encodeURIComponent(path)+'">'+escape(label)+'</a>');
  }
  if(r.passed){
    passed++;
    await link('answer-0.png','问答截图');
    await link('screen.png','最后的页面');
  }
  for(const f of r.files){
    const path=basename(f.path);
    const title=path==='before.svg'?'修改前':path==='moved.svg'?'移动后':'导出结果';
    await link(path,title+' · '+path.split('.').at(-1).toUpperCase());
    exports++;
  }
  const messages=r.turns.map(t=>{
    const plain=t.calls.at(-1)?.kind==='answer';
    if(!t.calls.length)local++;else if(plain)answers++;else operations++;
    const label=!t.calls.length?'本地命令':plain?'模型回答':'模型请求操作';
    return '<li><strong>'+escape(t.text)+'</strong><p><small>'+label+'</small> '+escape(t.reply)+'</p></li>';
  });
  rows.push(`<details><summary>${escape(name)} · ${escape(app)} <span>${r.passed?'样例通过':'未通过'} · ${messages.length} 轮</span></summary>
    <section><nav>${links.join(' ')}</nav><p>${escape(r.model)} · 关闭页面共享</p>
    ${r.failure?'<p>'+escape(r.failure)+'</p>':''}<ol>${messages.join('')}</ol></section></details>`);
}
await writeFile(root+'/index.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>右侧助手逐页实测记录</title>
<style>
body{font:16px/1.65 system-ui,sans-serif;color:#25313c;background:#f5f7f8;margin:2rem auto;padding:0 1rem;max-width:860px}
h1{font-size:1.65em}p{margin:.6rem 0}details{background:white;border:1px solid #dde3e5;border-radius:10px;margin:12px 0}
summary{cursor:pointer;padding:15px;font-weight:600}span{float:right}span,small{color:#166654;font-size:14px}
section{padding:0 20px 8px}nav{display:flex;gap:1em;flex-wrap:wrap}a{color:#005b9c}
li{border-top:1px solid #eee;padding:12px 0;white-space:pre-wrap;overflow-wrap:anywhere}ol{padding-left:24px}
@media(max-width:500px){span{float:none;display:block}}
</style><main><h1>右侧助手逐页实测记录</h1>
<p>共测 ${tools.length} 页，${passed} 页的样例通过。记录含 ${answers} 轮模型回答、${operations} 轮模型操作请求、${local} 轮本地命令和 ${exports} 份导出文件。</p>
<p>展开可看右侧对话和原文件。各页取最近一次记录。测试在独立浏览器中使用内置样例或合成数据，按原工具的状态核验。只覆盖列出的场景，未逐个测试所有图标。</p>
<p>组图的吸附连线限同一面板。两种画图工具在导出后还测试了撤销，最后的页面与导出文件因此有差别。组图样例有字体和尺寸提示。凝胶图和印迹图由测试程序确认原生导出提示。</p>
${rows.join('\n')}</main></html>`);
console.log({passed,answers,operations,local,exports});
