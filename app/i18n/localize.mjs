// A build step that puts Chinese text and our connection points into a tool while it is being
// built. The tool's own files are read, never changed.
import path from 'node:path';
import { createRequire } from 'node:module';
import { createVisitor } from './messages.mjs';
import { translatePage } from './page-blocks.mjs';

const fallback = createRequire(new URL('../../vendor/packages/sigcurve/package.json', import.meta.url));
function babel(source) {
  const from = createRequire(path.resolve(import.meta.dirname, '../../vendor/packages', path.basename(source), 'package.json'));
  // Use a consistent set of Babel packages, even when a static tool has none.
  const modules = ['@babel/parser', '@babel/traverse', '@babel/generator', '@babel/types'];
  try { modules.forEach(id => from.resolve(id)); }
  catch (error) { if (error.code === 'MODULE_NOT_FOUND') return fallback; throw error; }
  return from;
}
const SHOWN = new Set(['badge', 'label', 'sub', 'subTitle', 'subtitle', 'text', 'title', 'description', 'hint', 'detail', 'aria-label', 'message']);

function shownAt(path) {
  let at = path.parentPath, child = path;
  while (at.isLogicalExpression() || at.isTemplateLiteral() || at.isBinaryExpression({ operator: '+' }) || (at.isConditionalExpression() && child.key !== 'test')) { child = at; at = at.parentPath; }
  if (at.isObjectProperty()) return child.key === 'value' && SHOWN.has(at.node.key.name);
  if (at.isCallExpression()) return at.node.callee.property?.name === 'notify';
  if (!at.isJSXExpressionContainer()) return false;
  if (at.parentPath.isJSXElement() || at.parentPath.isJSXFragment()) return true;
  return SHOWN.has(at.parent.name.name) && !['option', 'input'].includes(at.parentPath.parent.name.name);
}

/**
 * patches: { file: [[regex, replacement]] }; each must match exactly once, so a new version of the
 *          tool can't silently lose one.
 * engine:  engine files whose sentences are shown on screen. The rest of the engine keeps its
 *          English, because it goes into figures, exported files and the Methods text of a paper.
 * leave:   { file: true | [function names] } whose text goes into files or other tools, not on screen.
 * terms:   { match(file, code), module }: expressions that put an internal name on screen as it is.
 *
 * A key "File.tsx|text" is a wording for that file only. "<>|text" is only for text written in the
 * page itself, for words the code also uses as names.
 */
export function localize({
  name, source, appDir = 'apps/web', uiDir = path.join(appDir, 'src'), tailwind = true,
  ui, engineWords, engine = new Set(), patches = {}, leave = {}, terms,
}) {
  const from = babel(source);
  const uiRoot = path.relative(source, path.resolve(source, uiDir));
  const { parse } = from('@babel/parser'), traverse = from('@babel/traverse').default, generate = from('@babel/generator').default, t = from('@babel/types');
  const used = new Set(), patched = new Set(); let styled = false;
  function lookup(dict, base, key, kind) {
    const local = `${base}|${key}`, written = `<>|${key}`;
    if (kind !== 'compare' && Object.hasOwn(dict, local)) { used.add(local); return dict[local]; }
    if ((kind === 'jsx' || kind === 'attr') && Object.hasOwn(dict, written)) { used.add(written); return dict[written]; }
    if (kind !== 'local' && Object.hasOwn(dict, key)) { used.add(key); return dict[key]; }
  }
  const stays = (file) => leave[file] && ((at) => !at.findParent((x) => x.isThrowStatement())
    && (leave[file] === true || !!at.findParent((x) => x.isFunction() && leave[file].includes(x.node.id?.name ?? x.parent.id?.name))));
  // Without a value, a choice in a list is known by its text, so that has to be kept.
  const keepValue = (option, value) => {
    const { name: tag, attributes } = option.openingElement;
    if (tag.name === 'option' && !attributes.some((a) => a.name?.name === 'value')) attributes.push(t.jsxAttribute(t.jsxIdentifier('value'), value));
  };
  return {
    name: `bioplatform-${name.toLowerCase()}`, enforce: 'pre',
    translateHtml(html, id) {
      if (!ui) return html;
      return translatePage(html, key => lookup(ui, path.basename(id), key, key.startsWith('@') ? 'attr' : 'jsx'));
    },
    transform(code, id) {
      const file = path.relative(source, id.split('?')[0]);
      if (file.startsWith('..') || file.split(path.sep).includes('node_modules')) return;
      // Tailwind only writes the classes it finds, and looks for them next to our page unless told.
      if (tailwind && file.endsWith('.css')) return { code: code.replace(/@import (['"])tailwindcss\1(?=;)/, (m) => { styled = true; return `${m} source(${JSON.stringify(path.join(source, appDir))})`; }), map: null };
      if (!/\.(?:[jt]sx?|mjs)$/.test(file)) return;
      const isUi = !engine.has(file) && (!uiRoot || file.startsWith(uiRoot + path.sep));
      const dict = isUi ? ui : engine.has(file) ? engineWords : null;
      if (!dict && !patches[file]) return;
      for (const [find, put] of patches[file] ?? []) {
        const hits = code.match(new RegExp(find.source, find.global ? find.flags : find.flags + 'g'))?.length ?? 0;
        if (hits !== 1) throw new Error(`${name} 的 ${file} 变了，接入点匹配到 ${hits} 处：${find}`);
        code = code.replace(find, () => put); patched.add(file);
      }
      const ast = parse(code, /\.tsx?$/.test(file) ? { sourceType: 'module', plugins: ['jsx', 'typescript'] }
        : { sourceType: 'unambiguous', plugins: ['jsx'] }), base = path.basename(file);
      if (isUi && terms) {
        let hits = 0;
        traverse(ast, { Expression(at) {
          const { start, end } = at.node;
          if (at.isTemplateLiteral() || at.isConditionalExpression() || at.isLogicalExpression() || end - start > 90 || !terms.match(base, code.slice(start, end)) || !shownAt(at)) return;
          if (at.parentPath.parentPath.isJSXElement()) keepValue(at.parentPath.parent, t.jsxExpressionContainer(t.cloneNode(at.node)));
          at.replaceWith(t.callExpression(t.identifier('zhTerm'), [at.node])); at.skip(); hits++;
        } });
        if (hits) ast.program.body.unshift(t.importDeclaration([t.importSpecifier(t.identifier('zhTerm'), t.identifier('zhTerm'))], t.stringLiteral(terms.module)));
      }
      if (dict) traverse(ast, createVisitor({ t, file, keepValue, stays: stays(file),
        lookup: (key, _, kind) => lookup(dict, base, key, kind) }));
      const made = generate(ast, { sourceMaps: true, sourceFileName: id, jsescOption: { minimal: true } }, code);
      return { code: made.code, map: made.map };
    },
    report() {
      const missing = Object.keys(patches).filter((f) => !patched.has(f)), idle = [...Object.keys(ui ?? {}), ...Object.keys(engineWords ?? {})].filter((k) => !used.has(k));
      if (tailwind && !styled) throw new Error(`${name} 的样式入口变了，没有找到 @import 'tailwindcss'`);
      if (missing.length) throw new Error(`${name} 的这些接入点没有用上：${missing.join('、')}`);
      console.log(`${name}：中文 ${used.size} 条，接入点 ${patched.size} 个${idle.length ? `；${idle.length} 条翻译没有用到` : ''}`);
      if (process.env.IDLE) console.log(idle);
    },
  };
}
