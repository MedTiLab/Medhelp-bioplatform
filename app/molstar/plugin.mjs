import fs from 'node:fs';
import path from 'node:path';
const zh=JSON.parse(fs.readFileSync(new URL('../i18n/molstar.zh.json',import.meta.url)));
const required=(code,key,patch)=>{
  if(!code.includes(key))throw new Error('Mol* 界面入口已变化 '+key);
  return code.replaceAll(key,()=>patch);
};
function localize(code){
  // Limit translations to React labels and controls. State-tree keys, exports and structure data stay native.
  code=code.replace(/\b(children:|title:|header:|placeholder:|icon:(?:KI|ep),label:)"([^"\\\n]{1,170})"/g,
    (all,prefix,key)=>Object.hasOwn(zh,key)?prefix+JSON.stringify(zh[key]):all);
  for(const key of ['Nothing Loaded','Nothing Focused','Nothing Selected','Structure Tools','Select files...',
    'Toggle Controls Panel','Screenshot / State Snapshot','Reset Zoom','Settings / Controls Info','Illumination',
    'Augmented/Virtual Reality unavailable','Select focus using the menu','Click to Center Camera']){
    code=code.replaceAll(JSON.stringify(key),JSON.stringify(zh[key]));
  }
  code=required(code,'applyText(){return"Apply"}','applyText(){return"应用"}');
  code=required(code,'title:o.description,children:[!n','title:bpMolLabel(o.description),children:[!n');
  code=required(code,'isCollapsed?Rm:wm}),o.name]','isCollapsed?Rm:wm}),bpMolLabel(o.name)]');
  for(const label of ['t.param.label||vc(t.name)','this.props.param.label||vc(this.props.name)']){
    code=required(code,label,'bpMolLabel('+label+')');
  }
  code=code.replaceAll('" State Tree"','" 状态树"')
    .replaceAll('?"On":"Off"', '?"开启":"关闭"')
    .replaceAll('["auto","Auto"]','["auto","自动"]')
    .replaceAll('["model","Model"]','["model","模型"]')
    .replaceAll('["single","Chain"]','["single","链"]')
    .replaceAll('"Auto-crop "',' "自动裁剪 "')
    .replaceAll('". Click for help."','"，点击查看说明。"')
    .replaceAll('title:`Click to ${this.state.isCollapsed?"expand":"collapse"}`','title:this.state.isCollapsed?"点击展开":"点击收起"');
  return 'const bpMolWords='+JSON.stringify(zh)+';function bpMolLabel(s){return typeof s==="string"&&Object.hasOwn(bpMolWords,s)?bpMolWords[s]:s}\n'+code;
}
export const molstar=source=>({
  id:'molstar',kind:'package',source,versions:{molstar:'5.14.0'},
  notices:{LICENSE:path.join(source,'node_modules/molstar/LICENSE')},
  bridge:path.join(import.meta.dirname,'bridge.ts'),
  mount(dir){
    fs.cpSync(path.join(source,'node_modules/molstar/build/viewer'),dir,{recursive:true,filter:f=>!f.endsWith('.map')});
    const script=path.join(dir,'molstar.js');
    fs.writeFileSync(script,localize(fs.readFileSync(script,'utf8')));
  },
  page:html=>required(html,"window.addEventListener('unload', () => {","window.addEventListener('pagehide', event => { if(event.persisted)return;")
    .replace('lang="en"','lang="zh-CN"').replace('disabledExtensions: [],','layoutShowRemoteState: false, disabledExtensions: [],')
    .replace('}).then(viewer => {','}).then(viewer => { window.bpViewer=viewer;')
});
