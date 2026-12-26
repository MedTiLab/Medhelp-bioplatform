// Inside the frame, results go to the page next door instead of to a port of a desktop app.
import { findHost } from '../shared/bridge';
import type { Dataset } from '@pixelogy/web/lib/model';

export const host = findHost();
// openRealSample spreads dataset metadata into a new object. Its plane array
// retains identity. Keep the original File out of snapshots and exported JSON.
const originals = new WeakMap<Dataset['planes'], File>();
export function rememberOriginal(data: Dataset, file: File) {
  if (/\.(tiff?|png)$/i.test(file.name)) originals.set(data.planes, file);
  return data;
}
export const hasOriginal = (source: Dataset) => originals.has(source.planes);
export async function sendOriginal(source: Dataset, to: 'gelfigure'|'blotfigure') {
  if (!host) throw new Error('请在平台中打开。');
  const file = originals.get(source.planes);
  if (!file) return '没有这张图的原始 TIFF 或 PNG。请先打开原文件。';
  const effect = to === 'gelfigure' ? '在“凝胶图”中打开新项目，可能替换当前项目' : '在“印迹图”中导入，有项目时会提示追加';
  if (!confirm('将用原文件“' + file.name + '”' + effect + '，不带图像页的显示调整和标注。继续吗？')) return '已取消。';
  return host.give(to, [{name:file.name, bytes:new Uint8Array(await file.arrayBuffer())}]);
}
/** SigCurve and FlowCyto are pages of this frame; pStash is still a separate program. */
export const nextDoor = (bridge: number) => !!host && bridge < 2;
/** SigCurve opens what it receives as a new workspace, and its undo brings the old one back. */
export const REPLACES = '送过去会换掉“统计”里打开的内容，在那边按 ⌘Z 可以找回。';
export async function sendToFlow(name: string, file: Blob): Promise<string> {
  if (!host) throw new Error('只有在外框里才能直接送到“流式”。');
  return host.give('flowcyto', [{ name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
}
