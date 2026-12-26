// Finds and replaces interface text in a tool's source at build time.
// Only text written in the code is touched, so people's own data is never translated.
import { translatePage } from './page-blocks.mjs';

const DOM_ATTRS = new Set(['title', 'aria-label', 'ariaLabel', 'aria-description', 'placeholder', 'alt', 'label']);
const MARKUP = /<(?:div|p|a|form|li|ul|h[1-6]|span|button|input|select|option|label|table|th|td|tr|aside|section|strong|b|em|i|small|article|header|footer|main)\b[^>]*>/i;
const prop = n => n?.name ?? n?.value;
function jsxCall(node) {
  if (node?.type !== 'CallExpression') return false;
  const c = node.callee.expressions?.at(-1) ?? node.callee;
  return /^_?jsx(?:s|DEV)?$/.test(prop(c.property ?? c));
}
const ATTRS = new Set(['title', 'aria-label', 'ariaLabel', 'placeholder', 'label', 'alt', 'subtitle', 'description', 'hint', 'help', 'caption', 'text', 'name', 'badge', 'heading', 'message', 'aria-description', 'tooltip', 'emptyLabel', 'confirmLabel', 'cancelLabel', 'suffix', 'unit', 'detail', 'summary']);
const SKIP_PROPS = new Set(['keywords', 'className', 'id', 'key', 'type', 'icon', 'href', 'url', 'font', 'fontFamily', 'background', 'backgroundColor', 'border', 'borderBottom', 'borderTop', 'borderLeft', 'borderRight', 'boxShadow', 'transition', 'transform', 'animation', 'gridTemplateColumns', 'gridTemplateRows', 'gridArea', 'padding', 'margin', 'inset', 'color', 'outline', 'filter', 'backdropFilter', 'WebkitBackdropFilter', 'flex', 'maxWidth', 'minWidth', 'width', 'height', 'maxHeight', 'clipPath', 'cursor', 'overflow', 'method', 'action', 'eventType', 'testId']);
const SKIP_CALLS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches', 'matchMedia', 'getAttribute', 'setAttribute', 'removeAttribute', 'addEventListener', 'removeEventListener', 'createElement', 'createElementNS', 'getItem', 'setItem', 'removeItem', 'getElementById', 'startsWith', 'endsWith', 'includes', 'indexOf', 'split', 'replace', 'replaceAll', 'RegExp', 'test', 'match', 'invokeDesktop', 'fetch', 'toLocaleString', 'Set', 'require', 'log', 'warn', 'error', 'debug']);
const LETTERS = /[A-Za-z]{2}|^[A-Z]$/;
const PLURAL = new Set(['', 's', 'es']);

export const squash = s => s.replace(/\s+/g, ' ').trim();

// JSX whitespace rules: line breaks and the indentation around them disappear.
export function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  if (lines.length === 1) return raw.replace(/\t/g, ' ');
  return lines.map((l, i) => { let t = l.replace(/\t/g, ' '); if (i) t = t.replace(/^ +/, ''); if (i < lines.length - 1) t = t.replace(/ +$/, ''); return t; }).filter(Boolean).join(' ');
}
const isPlural = n => n?.type === 'ConditionalExpression' && [n.consequent, n.alternate].every(x => x.type === 'StringLiteral' && PLURAL.has(x.value)) && n.consequent.value !== n.alternate.value;

/** `stays(path)` is true for text that should keep its original wording. */
export function createVisitor({ t, lookup, seen, file, stays, keepValue }) {
  const note = (kind, key, extra) => seen?.({ file, kind, key, ...extra });
  const find = (kind, key, extra) => { note(kind, key, extra); return lookup?.(key, file, kind); };
  const markup = raw => translatePage(raw, key => {
    const attr = key.startsWith('@');
    return find(attr ? 'attr' : 'jsx', key) ?? (attr ? find('attr', key.slice(1)) : undefined);
  });
  // Unlike JSX, compiled option elements are ordinary calls with a props object.
  function compiledOption(path, original) {
    const props = path.parentPath.parentPath;
    if (!props?.isObjectExpression() || prop(path.parent.key) !== 'children' || !jsxCall(props.parent) ||
        props.parent.arguments[0].value !== 'option' || props.node.properties.some(p => prop(p.key) === 'value')) return;
    const node = t.stringLiteral(original); node.zh = true;
    props.node.properties.unshift(t.objectProperty(t.identifier('value'), node));
  }

  function translateChildren(path) {
    if (stays?.(path)) return;
    const kids = [];
    for (const c of path.node.children) {
      if (c.type === 'JSXText') { const s = jsxText(c.value); if (s) kids.push({ text: s }); }
      else if (c.type === 'JSXExpressionContainer') {
        if (c.expression.type === 'JSXEmptyExpression') continue;
        if (c.expression.type === 'StringLiteral') kids.push({ text: c.expression.value });
        else if (isPlural(c.expression)) kids.push({ plural: true, node: c });
        else kids.push({ node: c });
      } else kids.push({ node: c });
    }
    const real = i => kids[i].text !== undefined && kids[i].text.trim();
    let a = 0, b = kids.length - 1;
    while (a <= b && !real(a)) a++;
    while (b >= a && !real(b) && !kids[b].plural) b--;
    if (a > b) return;
    const core = kids.slice(a, b + 1), holes = [];
    let key = '';
    for (const k of core) { if (k.text !== undefined) key += k.text; else if (!k.plural) { key += `{${holes.length}}`; holes.push(k.node); } }
    const lead = /^\s*/.exec(key)[0], tail = /\s*$/.exec(key)[0];
    key = squash(key);
    if (!LETTERS.test(key.replace(/\{\d+\}/g, ''))) return;
    const out = find('jsx', key);
    if (out === undefined || out === key) return;
    if (!holes.length && path.isJSXElement()) keepValue?.(path.node, t.stringLiteral(key));
    const made = [];
    const say = s => { if (s) made.push(t.jsxExpressionContainer(t.stringLiteral(s))); };
    let at = 0; const whole = (lead ? ' ' : '') + out + (tail ? ' ' : '');
    for (const m of whole.matchAll(/\{(\d+)\}/g)) { say(whole.slice(at, m.index)); if (!holes[+m[1]]) throw new Error(`${file}: “${out}” 用了不存在的占位符 ${m[0]}`); made.push(holes[+m[1]]); at = m.index + m[0].length; }
    say(whole.slice(at));
    path.node.children = [...kids.slice(0, a).map(k => k.node ?? t.jsxExpressionContainer(t.stringLiteral(k.text))), ...made, ...kids.slice(b + 1).map(k => k.node ?? t.jsxExpressionContainer(t.stringLiteral(k.text)))];
  }

  // Where does a plain string sit? null = never text, 'attr'/'str' = text, risk = also used to compare.
  function place(path) {
    const p = path.parent;
    if (stays?.(path)) return null;
    if (path.findParent(x => x.isTSType() || x.isImportDeclaration() || x.isTSEnumMember())) return null;
    if ((p.type === 'ExportNamedDeclaration' || p.type === 'ExportAllDeclaration') && p.source === path.node) return null;
    if (path.key === 'key' && !p.computed) return null;
    if (p.type === 'MemberExpression' && path.key === 'property') return null;
    if (path.parentPath.isBinaryExpression() && /^[!=]==?$/.test(p.operator) || path.parentPath.isSwitchCase()) return 'compare';
    if (p.type === 'JSXAttribute') return ATTRS.has(p.name.name) ? 'attr' : null;
    if (p.type === 'JSXExpressionContainer' && path.parentPath.parentPath.isJSXElement()) return p.expression.type === 'StringLiteral' ? null : 'str';
    const jsxAttr = path.findParent(x => x.isJSXAttribute() || x.isJSXElement() || x.isFunction() || (x.isObjectProperty() && ATTRS.has(x.node.key.name)));
    if (jsxAttr?.isJSXAttribute() && !ATTRS.has(jsxAttr.node.name.name)) return null;
    let up = path.parentPath, child = path;
    while (up && (up.isConditionalExpression() || up.isLogicalExpression() || up.isTSAsExpression() || up.isParenthesizedExpression() || up.isArrayExpression() || up.isTemplateLiteral() || up.isTSSatisfiesExpression() || up.isBinaryExpression({ operator: '+' }))) { if (up.isConditionalExpression() && child.key === 'test') break; child = up; up = up.parentPath; }
    if (up?.isAssignmentExpression() && child.key === 'right' && t.isMemberExpression(up.node.left)) {
      const field = prop(up.node.left.property);
      if (field === 'textContent' || field === 'innerText') return 'jsx';
      if (field === 'innerHTML' || field === 'outerHTML') return 'html';
      if (DOM_ATTRS.has(field)) return 'attr';
      if (['value', 'className', 'id', 'href', 'src'].includes(field)) return null;
    }
    if (up?.isObjectProperty()) {
      const key = prop(up.node.key);
      if (SKIP_PROPS.has(key)) return null;
      const props = up.parentPath;
      if (props.isObjectExpression() && jsxCall(props.parent) && props.parent.arguments[1] === props.node) {
        if (key === 'children') return 'jsx';
        return DOM_ATTRS.has(key) ? 'attr' : null;
      }
    }
    if (up?.isBinaryExpression() || up?.isSwitchCase()) return 'compare';
    if (up?.isCallExpression() || up?.isNewExpression()) {
      const c = up.node.callee, name = prop(c.property ?? c);
      if (jsxCall(up.node)) return null;
      if (name === 'setAttribute' && child.key === 1 && DOM_ATTRS.has(up.node.arguments[0]?.value)) return 'attr';
      if (name === 'insertAdjacentHTML') return child.key === 1 ? 'html' : null;
      if (SKIP_CALLS.has(name)) return null;
    }
    return 'str';
  }
  const CSSISH = /^(var|calc|clamp|min|max|rgba?|hsla?|url|repeat|translate|scale|rotate|linear-gradient|color-mix|inset|cubic-bezier|blur)\(|^#[0-9a-f]{3,8}\b|\bsc-|^[\w-]+(\.[\w-]+)+$|^[a-z]+(-[a-z0-9]+)+$|^[a-z]+([A-Z][a-z0-9]*)+$|^\d+(px|em|rem|%|ms|s)?( [\d(]| (solid|dashed|dotted|auto|ease|linear|calc|var)\b|$)|^M\d|^https?:|^\.|^[a-z_]+$|^(?:-apple|"|')/;

  return {
    JSXElement: { exit: translateChildren }, JSXFragment: { exit: translateChildren },
    ConditionalExpression(path) { if (lookup && isPlural(path.node) && !stays?.(path) && /\.tsx?$/.test(file)) path.replaceWith(t.stringLiteral('')); },
    StringLiteral(path) {
      if (path.node.zh) return;
      const s = path.node.value, key = squash(s);
      if (!LETTERS.test(key)) return;
      const kind = place(path); if (!kind) return;
      const display = kind === 'jsx' || (kind === 'attr' && !path.parentPath.isJSXAttribute());
      if (!display && CSSISH.test(key) && lookup?.(key, file, 'local') === undefined) return;
      const html = kind === 'html' || (kind === 'str' && MARKUP.test(s));
      const out = html ? markup(s) : find(kind, key);
      if (out === undefined || out === (html ? s : key)) return;
      const text = html ? out : (/^\s/.test(s) ? ' ' : '') + out + (/\s$/.test(s) ? ' ' : '');
      if (kind === 'jsx') compiledOption(path, s);
      const node = t.stringLiteral(text); node.zh = true;
      path.replaceWith(path.parentPath.isJSXAttribute() ? t.jsxExpressionContainer(node) : node); path.skip();
    },
    TemplateLiteral(path) {
      if (path.node.zh || path.parentPath.isTaggedTemplateExpression()) return;
      const holes = []; let raw = '';
      path.node.quasis.forEach((q, i) => { raw += q.value.cooked; const e = path.node.expressions[i]; if (e && !isPlural(e)) { raw += `{${holes.length}}`; holes.push(e); } });
      const key = squash(raw), bare = squash(key.replace(/\{\d+\}/g, ' '));
      if (!LETTERS.test(bare)) return;
      const kind = place(path); if (!kind) return;
      const html = kind === 'html' || (kind === 'str' && MARKUP.test(raw));
      if (!html && (CSSISH.test(key) || /^(sc|osi|cmdk)-|[;{}]\s*$|=>/.test(bare))) return;
      const out = html ? markup(raw) : find(kind === 'str' ? 'tpl' : kind, key);
      if (out === undefined || out === (html ? raw : key)) return;
      const text = html ? out : (/^\s/.test(raw) ? ' ' : '') + out + (/\s$/.test(raw) ? ' ' : '');
      const slots = s => (s.match(/\{\d+\}/g) ?? []).sort().join(',');
      if ((html || kind === 'jsx' || kind === 'attr') && slots(raw) !== slots(text)) throw new Error(`${file}: “${text}” 的占位符与原文不符`);
      const q = [], ex = []; let at = 0;
      for (const m of text.matchAll(/\{(\d+)\}/g)) { q.push(text.slice(at, m.index)); if (!holes[+m[1]]) throw new Error(`${file}: “${out}” 用了不存在的占位符 ${m[0]}`); ex.push(holes[+m[1]]); at = m.index + m[0].length; }
      q.push(text.slice(at));
      const esc = s => s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
      const node = t.templateLiteral(q.map((s, i) => t.templateElement({ raw: esc(s), cooked: s }, i === q.length - 1)), ex); node.zh = true;
      path.replaceWith(node);
    },
  };
}
