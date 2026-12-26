import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, realpathSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import installed from '../app/shared/installed.json' with {type:'json'};
import sources from '../sources.lock.json' with {type:'json'};

test('现用工具与来源一一对应，版本号和提交号不再进入目录名',()=>{
  const folders=Object.values(sources).map(m=>m.folder);
  assert.deepEqual(folders.sort(),Object.keys(installed).filter(id=>id!=='molstar').sort());
  assert.equal(installed.molstar,'vendor/packages/molstar');
  for (const entry of Object.values(sources)) {
    assert.match(entry.folder,/^[a-z][a-z0-9]*$/);
    assert.equal(installed[entry.folder],entry.folder);
    assert.match(entry.commit,/^[a-f0-9]{40}$/);
    assert.match(entry.tree,/^[a-f0-9]{64}$/);
    assert.match(entry.archiveSha256,/^[a-f0-9]{64}$/);
    assert.ok(!('archive' in entry));
  }
});

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'bp-sources-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const scripts=join(root,'scripts');
  mkdirSync(scripts);
  for(const name of ['unpack.py','add-source.mjs'])
    copyFileSync(resolve(import.meta.dirname,'../scripts',name),join(scripts,name));
  const lock=join(root,'sources.lock.json');
  writeFileSync(lock,'{}\n');
  const commit='a'.repeat(40);
  const zip=join(root,'Example.zip');
  const archive=(name='Example/src/code.js')=>execFileSync('python3',['-c',`
from pathlib import Path
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.comment=sys.argv[2].encode()
    z.write(sys.argv[3], 'Example/LICENSE')
    z.writestr(sys.argv[4], 'original')
`,zip,commit,resolve(import.meta.dirname,'../LICENSE'),name]);
  const run=(exe,...args)=>spawnSync(exe,args,{cwd:root,encoding:'utf8'});
  const add=(version=commit)=>run(process.execPath,'scripts/add-source.mjs','example/Example',version,'example',zip);
  const check=(...args)=>run('python3','scripts/unpack.py',...args);
  return {root,lock,archive,add,check};
}

test('离线导入和常规准备只使用 reference，校验不生成第二份源码',t=>{
  const {root,archive,add,check}=fixture(t);
  archive();
  const imported=add();
  assert.equal(imported.status,0,imported.stderr);
  const ref=join(root,'reference');
  assert.deepEqual(readdirSync(ref),['example']);
  assert.notEqual(add().status,0);
  assert.equal(check('--check').status,0);
  assert.equal(check('example').status,0);
  assert.equal(check('--check','Example').status,0);
  assert.equal(check().status,0);
  assert.ok(!existsSync(join(root,'vendor')));
  const modules=join(ref,'example/node_modules');
  mkdirSync(modules);
  assert.match(check('--check').stderr,/node_modules/);
  rmSync(modules,{recursive:true});
  writeFileSync(join(ref,'old.zip'),'unregistered');
  assert.match(check('--check').stderr,/未登记/);
  const original=join(ref,'example/src/code.js');
  writeFileSync(original,'changed');
  assert.match(check('example').stderr,/与锁定版本不一致/);
  assert.equal(readFileSync(original,'utf8'),'changed');
  writeFileSync(original,'original');
  symlinkSync(join(ref,'example/src'),join(ref,'example/alias'));
  assert.match(check('example').stderr,/链接/);
});

test('提交号不符和越界压缩包不会改写登记表或留下源码',t=>{
  const {root,lock,archive,add}=fixture(t);
  archive();
  assert.match(add('b'.repeat(40)).stderr,/提交号不符/);
  archive('Example/../outside');
  assert.match(add().stderr,/不安全的归档路径/);
  assert.equal(readFileSync(lock,'utf8'),'{}\n');
  assert.ok(!existsSync(join(root,'reference/example')));
});

test('统一准备和复查依赖，保留工作区链接、不同版本和内容差异',t=>{
  const {root,lock}=fixture(t);
  const scripts=join(root,'scripts');
  copyFileSync(resolve(import.meta.dirname,'../scripts/deps.py'),join(scripts,'deps.py'));
  writeFileSync(lock,JSON.stringify({SigCurve:sources.SigCurve,BondSmith:sources.BondSmith}));
  const sig=join(root,'reference/sigcurve'), bond=join(root,'reference/bondsmith/apps/desktop');
  const workspace=join(sig,'apps/web');
  mkdirSync(workspace,{recursive:true});
  mkdirSync(bond,{recursive:true});
  writeFileSync(join(workspace,'package.json'),'{"name":"web"}');
  function pin(dir,version,file) {
    writeFileSync(join(dir,'package.json'),JSON.stringify({name:version}));
    const packages={
      'node_modules/shared':{version:'1.0.0',integrity:'same'},
      'node_modules/peer':{version,integrity:'different-'+version}
    };
    if(dir===sig)packages['node_modules/web']={link:true,resolved:'apps/web'};
    writeFileSync(file,JSON.stringify({packages}));
  }
  pin(sig,'1.0.0',join(sig,'package-lock.json'));
  pin(bond,'2.0.0',join(scripts,'bondsmith-lock.json'));
  // An isolated npm stand-in. No package registry or network access.
  writeFileSync(join(scripts,'npm'),`#!/usr/bin/env python3
import json, sys, shutil
from pathlib import Path
assert sys.argv[1]=='ci' and '--ignore-scripts' in sys.argv
for key,item in json.loads(Path('package-lock.json').read_text())['packages'].items():
    p=Path(key)
    if item.get('link'):
        assert Path('apps/web/package.json').is_file()
        p.symlink_to('../apps/web')
    else:
        p.mkdir(parents=True)
        (p/'package.json').write_text(json.dumps(item))
        (p/'index.js').write_text('same bytes')
        (p/'local.js').write_text(Path('package.json').read_text())
shutil.copyfile('package-lock.json','node_modules/.package-lock.json')
`,{mode:0o755});
  const run=(...args)=>spawnSync('python3',['scripts/deps.py',...args,'sigcurve','bondsmith'],{
    cwd:root,env:{...process.env,PATH:scripts+':'+process.env.PATH},encoding:'utf8'
  });
  assert.notEqual(run('--check').status,0);
  assert.ok(!existsSync(join(root,'vendor')));
  for(const args of [[],['--check'],[]]){
    const result=run(...args);
    assert.equal(result.status,0,result.stderr);
  }
  const store=join(root,'vendor/packages');
  const file=(tool,name)=>join(store,tool,'node_modules',name);
  const same=name=>statSync(file('sigcurve',name)).ino===statSync(file('bondsmith',name)).ino;
  assert.equal(same('shared/index.js'),true);
  assert.equal(same('peer/index.js'),false);
  assert.equal(same('shared/local.js'),false);
  assert.equal(realpathSync(file('sigcurve','web')),realpathSync(workspace));
  assert.deepEqual(readdirSync(bond),['package.json']);
  assert.deepEqual(readdirSync(sig).sort(),['apps','package-lock.json','package.json']);
  writeFileSync(join(sig,'package-lock.json'),'{}');
  assert.match(run('--check').stderr,/已变化/);
});
