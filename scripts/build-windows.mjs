// Writes the files a Windows computer downloads to connect Claude: build-windows.mjs <folder> <web address> <broker origin>
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder, web, origin] = process.argv.slice(2);
if (!folder || !/^https?:\/\/[\w.:/-]+$/.test(web ?? '') || !/^https?:\/\/[\w.:-]+$/.test(origin ?? '')) throw new Error('Usage: build-windows.mjs <folder> <web address> <broker origin>');
await mkdir(folder, { recursive: true });
await build({ entryPoints: [join(import.meta.dirname, 'claude-bridge.ts')], outfile: join(folder, 'claude-bridge.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22' });
for (const name of ['conectar-claude.cmd', 'claude-windows.ps1', 'claude-bridge.cmd']) {
  const source = await readFile(join(import.meta.dirname, 'windows', name), 'utf8');
  await writeFile(join(folder, name), source.replaceAll('__WEB__', web).replaceAll('__ORIGIN__', origin));
}
