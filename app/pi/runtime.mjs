// Load the agent only on demand. Never start a coding session or load user
// extensions, workspace files, model registries or a MedHelp account.
import { homedir } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const scope = '@earendil-works';
const platform = process.platform + '-' + process.arch;
const medhelp = version => join(homedir(), '.medhelp/pi/runtime', version, platform);
const roots = () => process.env.BP_PI_RUNTIME ? [process.env.BP_PI_RUNTIME] : [
  join(import.meta.dirname, '../..'), medhelp('0.84.3'),
  '/Applications/MedHelp.app/Contents/Resources/kernel-runtime/pi-runtime', medhelp('1.11.0')
];

export async function loadPi(api) {
  for (const root of roots()) {
    const packages = join(root, 'node_modules', scope);
    for (const dir of [packages, join(packages, 'pi-coding-agent/node_modules', scope)]) {
      if (!existsSync(join(dir, 'pi-agent-core/package.json'))) continue;
      const metadata = name => JSON.parse(readFileSync(join(dir, name, 'package.json'), 'utf8'));
      const core = metadata('pi-agent-core'), ai = metadata('pi-ai');
      if (core.version !== ai.version || !['0.84.3', '1.11.0'].includes(core.version) ||
          core.license !== 'MIT' || ai.license !== 'MIT') continue;
      const load = path => import(pathToFileURL(join(dir, path)).href);
      const [{ Agent }, { streamSimple }] = await Promise.all([
        load('pi-agent-core/dist/index.js'), load('pi-ai/dist/api/'+api+'.js')
      ]);
      return { Agent, streamSimple, version: core.version };
    }
  }
  throw new Error('未找到可用的 Pi 运行环境。');
}
