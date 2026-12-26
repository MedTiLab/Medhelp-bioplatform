// SigCurve picks a notification's colour by looking for English words in it.
// This does the same for the Chinese wording.
export function toneOf(message: string): 'error' | 'warning' | 'info' | 'success' | null {
  if (!/[\u4e00-\u9fff]/.test(message)) return null;
  if (/失败|出错|无法|无效|连不上|找不到|不符合/.test(message)) return 'error';
  if (/^请|先|没有|没开|已取消|已关闭严格/.test(message)) return 'warning';
  if (/^已(撤销|重做|切换)|改为/.test(message)) return 'info';
  if (/^已|完成/.test(message)) return 'success';
  return null;
}
