"""Prepare isolated npm dependency trees and share matching immutable files."""
import argparse
from collections import defaultdict
import filecmp
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / 'vendor/packages'
PINS = ROOT / 'scripts/dependencies'


def read(path):
    return json.loads(path.read_text())


def inputs(tool, entry):
    source = ROOT / 'reference' / tool / entry.get('deps', '.')
    override = PINS / tool
    manifest = (override if override.is_dir() else source) / 'package.json'
    lock = manifest.with_name('package-lock.json')
    if tool == 'bondsmith':
        lock = ROOT / 'scripts/bondsmith-lock.json'
    return source, manifest, lock


def workspace_links(packages):
    for name, info in packages.items():
        if not info.get('link'):
            continue
        target = info['resolved']
        if not re.fullmatch(r'node_modules/(?:@[\w.-]+/)?[\w.-]+', name) or '..' in Path(name).parts:
            raise ValueError(f'工作区链接路径无效 {name}')
        if not re.fullmatch(r'(apps|packages)/[\w-][\w.-]*', target):
            raise ValueError(f'工作区来源无效 {target}')
        yield name, target


def install(dest, source, manifest, lock):
    # npm sees only manifests during installation. Never let it write to a workspace.
    STORE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=STORE) as tmp:
        stage = Path(tmp) / 'install'
        stage.mkdir()
        shutil.copyfile(manifest, stage / 'package.json')
        shutil.copyfile(lock, stage / 'package-lock.json')
        links = list(workspace_links(read(lock)['packages']))
        for _, rel in links:
            (stage / rel).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / rel / 'package.json', stage / rel / 'package.json')
        command = ['npm', 'ci', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund']
        if manifest.is_relative_to(PINS):
            command.append('--legacy-peer-deps')
        subprocess.run(command, cwd=stage, check=True)
        # Keep npm's module layout, but point workspace entries to the only source tree.
        for name, rel in links:
            link = stage / name
            if not link.is_symlink() or link.resolve() != stage / rel:
                raise ValueError(f'npm 工作区链接异常 {name}')
            link.unlink()
            link.symlink_to(os.path.relpath(source / rel, (dest / name).parent))
        for folder in ('apps', 'packages'):
            if (stage / folder).exists():
                shutil.rmtree(stage / folder)
        stage.rename(dest)


def inventory(dest, source, manifest, lock, groups):
    for pin, name in [(manifest, 'package.json'), (lock, 'package-lock.json')]:
        if pin.read_bytes() != (dest / name).read_bytes():
            raise ValueError(f'{dest.name} 的 {name} 已变化，请先归档旧依赖目录 {dest}')
    required = read(lock)['packages']
    installed = read(dest / 'node_modules/.package-lock.json')['packages']
    for name, rel in workspace_links(required):
        link = dest / name
        if not link.is_symlink() or link.resolve(strict=True) != (source / rel).resolve(strict=True):
            raise ValueError(f'工作区依赖未指向原始源码 {link}')
    for name, info in required.items():
        if name.startswith('node_modules/') and not info.get('optional') and name not in installed:
            raise ValueError(f'缺少锁定依赖 {dest / name}')
    count = 0
    for name, info in installed.items():
        if not name.startswith('node_modules/'):
            continue
        if '..' in Path(name).parts or name not in required or any(
            info.get(k) != required[name].get(k) for k in ('integrity', 'version', 'link')
        ):
            raise ValueError(f'已安装依赖与锁文件不符 {dest / name}')
        if info.get('link'):
            continue
        folder = dest / name
        if folder.resolve() != folder or read(folder / 'package.json').get('version') != info.get('version'):
            raise ValueError(f'依赖位置或版本不符 {folder}')
        if info.get('integrity'):
            key = (name.split('node_modules/')[-1], info.get('version'), info['integrity'])
            groups[key].append(folder)
        count += 1
    print(f'{dest.name} 核对了 {count} 个依赖', flush=True)


def share(groups, check, scratch):
    # Never merge package directories. The same package may resolve different peers.
    shared = saved = 0
    for folders in groups.values():
        if len(folders) < 2:
            continue
        seen = {}
        for folder in folders:
            for base, dirs, files in os.walk(folder):
                dirs[:] = [d for d in dirs if d != 'node_modules' and not d.startswith('.')]
                for name in files:
                    file = Path(base) / name
                    attrs = file.lstat()
                    if not stat.S_ISREG(attrs.st_mode) or name.startswith('.'):
                        continue
                    key = (file.relative_to(folder), attrs.st_size, attrs.st_mode & 0o555)
                    original = seen.setdefault(key, file)
                    if file == original:
                        continue
                    if not file.samefile(original):
                        if not filecmp.cmp(original, file, shallow=False):
                            continue
                        if check:
                            raise ValueError(f'发现未合并的相同依赖文件 {file}，请运行 npm run prepare:sources')
                        # Replace atomically, and prevent accidental cross-tool edits.
                        original.chmod(attrs.st_mode & 0o555)
                        link = scratch / 'shared'
                        os.link(original, link)
                        link.replace(file)
                    shared += 1
                    saved += attrs.st_size
    print(f'共用 {shared:,} 个重复文件，减少 {saved:,} 字节的独立副本')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='只核验，不安装或链接文件')
    parser.add_argument('tools', nargs='*', help='只准备指定工具的依赖')
    args = parser.parse_args()
    tools = {entry['folder']: entry for entry in read(ROOT / 'sources.lock.json').values() if entry.get('deps')}
    tools['molstar'] = {}
    if set(args.tools) - tools.keys():
        parser.error('工具没有登记 npm 依赖')
    groups = defaultdict(list)
    for tool, entry in tools.items():
        dest = STORE / tool
        if not dest.exists() and args.tools and tool not in args.tools:
            continue
        spec = inputs(tool, entry)
        if not dest.exists() and not args.check:
            install(dest, *spec)
        inventory(dest, *spec, groups)
    if args.check:
        share(groups, True, None)
    else:
        with tempfile.TemporaryDirectory(dir=STORE) as scratch:
            share(groups, False, Path(scratch))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from error
