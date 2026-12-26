// Splits a static HTML page into runs of text with their inline markup, so whole sentences can be translated.
const INLINE = /^<\/?(a|abbr|b|br|code|em|i|kbd|small|strong|sub|sup|wbr)\b/i;
const SKIP = /<(script|style|pre)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi;
const TAG = /(<\/?[a-z!](?:"[^"]*"|'[^']*'|[^<>"'])*>)/gi;
const ATTR = /(\s+)([^\s="'>]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/g;
const squash = (text) => text.replace(/\s+/g, ' ').trim();
const words = (text) => /[A-Za-z]{2}/.test(text.replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' '));

/** Calls `change(block)` for every block of text; a string answer replaces it. */
export function eachBlock(html, change, changeTag = (tag) => tag) {
  const kept = [];
  const body = html.replace(SKIP, (piece) => `<x-kept ${kept.push(piece) - 1}>`);
  let run = '';
  let out = '';
  let implicitOption = false;
  const flush = () => {
    if (!run) return;
    // Markup that wraps the whole run stays outside the text.
    const [, before, rest] = run.match(/^((?:\s|<[^>]+>)*)([\s\S]*)$/);
    const [, text, after] = rest.match(/^([\s\S]*?)((?:\s|<[^>]+>)*)$/);
    const opened = (before.match(/<[a-z][^>]*>/gi) ?? []).filter((t) => !/^<(br|wbr)/i.test(t)).length;
    const closed = (before.match(/<\//g) ?? []).length;
    const balanced = opened - closed === (after.match(/<\//g) ?? []).length - (after.match(/<[a-z]/gi) ?? []).length;
    const [head, core, tail] = balanced ? [before, text, after] : [run.match(/^\s*/)[0], run.trim(), run.match(/\s*$/)[0]];
    // A translated label must not change what is submitted. Do not duplicate
    // interpolations in dynamic options, which could evaluate JS twice.
    const changed = words(core) && !(implicitOption && /\{\d+\}/.test(run)) ? change(squash(core)) : undefined;
    if (implicitOption && changed !== undefined && changed !== core) {
      const value = squash(run.replace(/<[^>]+>/g, '')).replaceAll('"', '&quot;');
      out = out.slice(0, -1) + ` value="${value}">`;
    }
    out += (head + (changed ?? core) + tail).replace(TAG, changeTag);
    run = '';
  };
  for (const [i, piece] of body.split(TAG).entries()) {
    if (i % 2 && !INLINE.test(piece)) {
      flush();
      implicitOption = /^<option\b/i.test(piece) && !Array.from(piece.matchAll(ATTR)).some(m => m[2].toLowerCase() === 'value');
      out += changeTag(piece);
      continue;
    }
    if (/^<a\b/i.test(piece) && /<\/a>\s*$/i.test(run)) flush();
    run += piece;
  }
  flush();
  return out.replace(/<x-kept (\d+)>/g, (all, n) => kept[Number(n)] ?? all);
}

/** Puts a page into Chinese. Attribute texts are listed as "@text". */
export function translatePage(html, words, used = new Set()) {
  const say = typeof words === 'function' ? words : (key) => {
    if (!Object.hasOwn(words, key)) return;
    used.add(key); return words[key];
  };
  const changeTag = tag => tag.replace(ATTR, (all, space, name, eq, value) => {
    const quote = /^["']/.test(value) ? value[0] : '';
    const text = quote ? value.slice(1, -1) : value;
    if (/^<html\b/i.test(tag) && /^lang$/i.test(name) && text === 'en') return `${space}${name}${eq}"zh-CN"`;
    if (!/^(alt|aria-label|aria-description|placeholder|title)$/i.test(name)) return all;
    const zh = say('@' + squash(text));
    if (zh === undefined || zh === text) return all;
    const q = quote || '"';
    return space + name + eq + q + zh.replaceAll(q, q === '"' ? '&quot;' : '&#39;') + q;
  });
  return eachBlock(html, say, changeTag);
}
