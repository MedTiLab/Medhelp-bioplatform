// Supply the file and clipboard operations that the browser WASM client expects
// from its host, without pretending that the desktop Tauri plugin is present.
import { registerDroppedFiles } from '@bondsmith/web/ipc/wasmEngine';
import type { MultiUtiClipboardPayload } from '@bondsmith/web/ipc/osiBridge';
import type { ExportPayloadBytesDto } from '@bondsmith/web/ipc/client';
import { findHost } from '../shared/bridge';

const bytes = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));

async function pickFiles(extensions: string[], multiple = true) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = multiple;
  input.accept = extensions.map(ext => '.' + ext).join(',');
  const files = await new Promise<File[]>(resolve => {
    input.onchange = () => resolve([...input.files ?? []]);
    input.oncancel = () => resolve([]);
    input.click();
  });
  if (!files.length) return [];
  const paths = await registerDroppedFiles(files);
  return files.map((f, i) => ({ path: paths[i], name: f.name, sizeBytes: f.size, extension: f.name.split('.').pop() }));
}

async function saveOrShareFile(name: string, data: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes(data)], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { path: name, shared: false };
}

async function writeClipboardMultiUti(data: MultiUtiClipboardPayload) {
  const parts: Record<string, Blob> = {};
  if (data.plainText) parts['text/plain'] = new Blob([data.plainText], { type: 'text/plain' });
  if (data.pngBase64) parts['image/png'] = new Blob([bytes(data.pngBase64)], { type: 'image/png' });
  if (data.svgString && ClipboardItem.supports?.('image/svg+xml'))
    parts['image/svg+xml'] = new Blob([data.svgString], { type: 'image/svg+xml' });
  if (data.pdfBase64 && ClipboardItem.supports?.('application/pdf'))
    parts['application/pdf'] = new Blob([bytes(data.pdfBase64)], { type: 'application/pdf' });
  if (!Object.keys(parts).length) throw new Error('浏览器不支持这个剪贴板格式，请直接导出文件。');
  await navigator.clipboard.write([new ClipboardItem(parts)]);
  return { ok: true };
}

export const browserFiles = { pickFiles, saveOrShareFile, writeClipboardMultiUti };

export async function sendSvg(payload: ExportPayloadBytesDto) {
  const host = findHost();
  if (!host) throw new Error('请在 BioPlatform 里打开化学。');
  const name = payload.suggested_name || 'bondsmith-structure.svg';
  if (!window.confirm('把当前结构的 SVG 发到“组图”并打开组图页面？化学页面会保留。'))
    return { ok: false, message: '已取消发送。', elapsed_ms: 0 };
  const message = await host.give('figsmith', [{ name, bytes: bytes(payload.bytes_base64) }]);
  if (!message) throw new Error('组图没有确认收到文件。');
  return { ok: true, message, elapsed_ms: payload.elapsed_ms };
}
