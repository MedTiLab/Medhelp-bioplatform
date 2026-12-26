// What a typed sentence can start: the commands behind the tool's own ⌘K list, found by the
// words they share with it. Nothing here is a language model.
import { useEffect } from 'react';
import type { ToolAction } from './bridge';

export interface Command { id: string; group: string; label: string; subtitle?: string; keywords: string; run: () => void }

let commands: readonly Command[] = [], score: (item: any, query: string) => number = () => -1;
let heard: ((message: string) => void) | null = null;

export function useSharedCommands(items: readonly any[], rate: typeof score) { useEffect(() => { commands = items; score = rate; }, [items, rate]); }
/** Preserve the native command ids. Duplicate sample names must not select the first match. */
export function listCommands(allowed: (command: Command) => boolean): ToolAction[] {
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const { id } of commands) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return commands.filter(c => !duplicates.has(c.id) && allowed(c))
    .map(({ id, label, group }) => ({ id, label, note: group }));
}
/** Called with every notification the tool shows. */
export function noticed(message: string) { heard?.(message); }

/** Runs something and answers with what the tool itself reports about it, waiting while it is busy. */
export function reportOf(action: () => void, busy: () => unknown = () => false): Promise<string | null> {
  return new Promise((done) => {
    const finish = (message: string | null) => { heard = null; clearTimeout(timer); done(message); };
    const wait = () => { timer = setTimeout(() => (busy() ? wait() : finish(null)), 900); };
    let timer: ReturnType<typeof setTimeout>;
    wait();
    heard = finish;
    action();
  });
}

export const FILLER = /请|帮我|帮忙|给我|麻烦|我想要?|我要|能不能|可以|一下|好吗|谢谢|[吧吗呢啊的了]|这张|这个|当前|现在|再|把|给|用|做个?|画成?(?!布)|一?个|[换改切][为成]?换?|调成|设[为成]|运行|执行|生成|打开|图上?|到/g;
const bare = (s: string) => s.toLowerCase().replace(/（[^）]*）|\([^)]*\)/g, '').replace(/[\s·,，。.!！?？“”"'、:：/|–—+-]+/g, '');

/** How much of `a` appears in `b`: in one piece, and in order with gaps. */
function overlap(a: string, b: string) {
  let run = 0, r = new Array(b.length + 1).fill(0), q = r;
  for (const ch of a) {
    const r2 = [0], q2 = [0];
    for (let j = 1; j <= b.length; j++) { const same = ch === b[j - 1]; r2[j] = same ? r[j - 1] + 1 : 0; q2[j] = same ? q[j - 1] + 1 : Math.max(q[j], q2[j - 1]); run = Math.max(run, r2[j]); }
    r = r2; q = q2;
  }
  return { run, inOrder: q[b.length] };
}

export interface Match { command: Command; sure: boolean }
export function findCommands(text: string): Match[] {
  const kept = bare(text.replace(FILLER, '')), ask = kept.length < 2 ? bare(text) : kept;
  if (ask.length < 2) return [];
  if (!/[\u4e00-\u9fff]/.test(ask)) return commands.map((c) => ({ c, n: score(c, text) })).filter((x) => x.n >= 60).sort((a, b) => b.n - a.n).slice(0, 4).map((x, i, all) => ({ command: x.c, sure: all.length === 1 }));
  const rated = commands.map((c) => {
    const label = bare(c.label), { run, inOrder } = overlap(ask, label);
    return { c, whole: inOrder / ask.length, n: run < 2 ? 0 : (inOrder / ask.length) * 6 + (run / ask.length) * 4 + run / label.length };
  }).filter((x) => x.whole >= 0.6 && x.n > 0).sort((a, b) => b.n - a.n);
  const best = rated.filter((x) => x.n >= rated[0].n - 0.6).slice(0, 4);
  return best.map((x) => ({ command: x.c, sure: best.length === 1 && x.whole >= 0.8 }));
}
export const commandById = (id: string) => commands.find((c) => c.id === id);
