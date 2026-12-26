"""Verify the only set of source trees in reference/ or extract a local import."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import zipfile

ROOT = Path(__file__).resolve().parents[1]
IGNORED = {'.git', 'target', '.DS_Store'}


def source_files(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError(f'缺少源码目录或目录为链接 {directory}')

    def fail(error):
        raise error

    files = []
    for parent, dirs, names in os.walk(directory, onerror=fail):
        if 'node_modules' in dirs or 'node_modules' in names:
            raise ValueError(f'请将 {parent}/node_modules 移出源码目录，工具依赖统一放在 vendor/packages')
        dirs[:] = [name for name in dirs if name not in IGNORED]
        for name in dirs:
            if (Path(parent) / name).is_symlink():
                raise ValueError(f'源码目录中有链接 {parent}/{name}')
        for name in names:
            if name not in IGNORED:
                files.append((Path(parent) / name).relative_to(directory))
    if not files:
        raise ValueError(f'源码目录为空 {directory}')
    return sorted(files)


def tree_hash(directory, files):
    # The pinned digest includes every relative filename and its content.
    digest = hashlib.sha256()
    for relative in files:
        file = directory / relative
        if file.is_symlink() or not file.is_file():
            raise ValueError(f'源码文件缺失或为链接 {file}')
        digest.update(relative.as_posix().encode() + b'\0')
        with file.open('rb') as stream:
            digest.update(hashlib.file_digest(stream, 'sha256').digest())
    return digest.hexdigest()


def extract(archive, commit, dest):
    """Stage a single GitHub snapshot for add-source.mjs."""
    dest.mkdir()
    with open(archive, 'rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
        stream.seek(0)
        with zipfile.ZipFile(stream) as z:
            if z.comment.decode() != commit:
                raise ValueError('压缩包提交号不符')
            root = None
            for item in z.infolist():
                p = PurePosixPath(item.filename)
                mode = item.external_attr >> 16
                if not p.parts or p.is_absolute() or '..' in p.parts or '\\' in item.filename or stat.S_ISLNK(mode):
                    raise ValueError('不安全的归档路径 ' + item.filename)
                root = root or p.parts[0]
                if p.parts[0] != root or (len(p.parts) == 1 and not item.is_dir()):
                    raise ValueError('归档应仅包含一个项目目录')
                if item.is_dir():
                    continue
                out = dest.joinpath(*p.parts[1:])
                out.parent.mkdir(parents=True, exist_ok=True)
                with z.open(item) as data, out.open('xb') as fp:
                    shutil.copyfileobj(data, fp)
                if mode & 0o111:
                    out.chmod(0o755)
    files = source_files(dest)
    lic = next((p for p in files if re.fullmatch(r'(licen[cs]e|copying)(\.[a-z]+)?', str(p), re.I)), None)
    if not lic:
        raise ValueError('没有找到根目录许可证')
    text = ' '.join((dest / lic).read_text(errors='replace').lower().split())
    if 'permission is hereby granted, free of charge' in text and 'without restriction' in text and 'the software is provided' in text:
        license = 'MIT'
    elif 'redistribution and use in source and binary forms' in text:
        license = 'BSD-3-Clause' if 'neither the name' in text or 'may be used to endorse' in text else 'BSD-2-Clause'
    elif 'apache license' in text and 'version 2.0' in text:
        license = 'Apache-2.0'
    elif 'isc license' in text:
        license = 'ISC'
    elif 'cc0 1.0 universal' in text:
        license = 'CC0-1.0'
    else:
        raise ValueError('无法识别许可证，请人工核对 '+str(lic))
    return {'archiveSha256': sha, 'tree': tree_hash(dest, files), 'license': license}


def verify(folder, expected):
    source = ROOT / 'reference' / folder
    files = source_files(source)
    if tree_hash(source, files) != expected:
        raise ValueError(f'{source} 与锁定版本不一致，请核对来源')
    print(f'已核验 {folder}（{len(files)} 个文件）', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--extract', nargs=3, metavar=('ZIP', 'COMMIT', 'DEST'), help='核对归档并解压到新的临时目录')
    mode.add_argument('--check', action='store_true', help='核验 reference 中的源码（默认）')
    parser.add_argument('names', nargs='*', help='工具编号或上游项目名')
    args = parser.parse_args()
    if args.extract:
        archive, commit, stage = args.extract
        print(json.dumps(extract(archive, commit, Path(stage))))
        return
    entries = json.loads((ROOT / 'sources.lock.json').read_text())
    folders = set()
    for name, entry in entries.items():
        folder = entry['folder']
        if not re.fullmatch('[a-z][a-z0-9-]*', folder) or folder in folders:
            raise ValueError(f'{name} 的源码目录无效或重复')
        folders.add(folder)
    selected = set(args.names)
    unknown = selected - folders - entries.keys()
    if unknown:
        raise ValueError('未知来源 ' + ', '.join(sorted(unknown)))
    if not selected:
        for entry in (ROOT / 'reference').iterdir():
            if entry.name == '.DS_Store':
                continue
            if entry.is_symlink() or not entry.is_dir() or entry.name not in folders | {'medical-illustration-library'}:
                raise ValueError(f'请将未登记的参考文件移至归档 {entry}')
    for name, entry in entries.items():
        if not selected or {name, entry['folder']} & selected:
            verify(entry['folder'], entry['tree'])


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error)) from error
