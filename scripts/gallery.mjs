// Produce a portable gallery, so local PNGs can be copied without a web server.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import installed from '../app/shared/installed.json' with {type:'json'}

const root = resolve(import.meta.dirname, '..')
const template = await readFile(join(root,'docs/gallery.html'), 'utf8')
const images = {}
for (const id of [...Object.keys(installed), 'home', 'assistant']) {
  const png = await readFile(join(root,'docs/gallery',id+'.png'))
  images[id] = 'data:image/png;base64,'+png.toString('base64')
}
const html = template.replace('const images = null;', 'const images = '+JSON.stringify(images)+';')
if (html === template) throw new Error('请检查图集模板中的图片入口。')
const output = join(root, '.cache', 'gallery.html')
await mkdir(join(root,'.cache'), { recursive:true })
await writeFile(output, html)
console.log('请用浏览器打开',output)
