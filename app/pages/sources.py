"""Fetch only the locked demo tools in a fresh Actions checkout."""
import json
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from unpack import extract, verify

entries = {item['folder']: item for item in json.loads((ROOT / 'sources.lock.json').read_text()).values()}
for name in json.loads(Path(__file__).with_name('examples.json').read_text()):
    info = entries[name]
    dest = ROOT / 'reference' / name
    if not dest.exists():
        dest.parent.mkdir(exist_ok=True)
        with TemporaryDirectory(dir=dest.parent) as temp:
            archive = Path(temp) / 'source.zip'
            files = Path(temp) / 'files'
            url = f"https://codeload.github.com/{info['repo']}/zip/{info['commit']}"
            with urlopen(url, timeout=90) as response, archive.open('xb') as stream:
                shutil.copyfileobj(response, stream)
            result = extract(archive, info['commit'], files)
            if result['tree'] != info['tree'] or result['license'] != info['license']:
                raise ValueError(f'{name} 的文件或许可与锁定版本不一致')
            files.rename(dest)
    verify(name, info['tree'])
