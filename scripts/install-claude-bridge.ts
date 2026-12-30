// Installs the bridge as a login item of the current Mac user: npm run claude:bridge -- https://broker
// The pairing token stays on this Mac; the broker only needs the SHA-256 printed at the end.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

if (process.platform !== 'darwin') throw new Error('The Claude bridge installs only on macOS.');
const origin = process.argv[2]?.replace(/\/$/, '');
if (!origin?.startsWith('https://')) throw new Error('Pass the HTTPS address of the NoteHub broker.');

const configDirectory = join(homedir(), '.config', 'notehub');
const configPath = join(configDirectory, 'claude-bridge.json');
mkdirSync(configDirectory, { recursive: true, mode: 0o700 });
const token: string = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')).token : randomBytes(32).toString('base64url');
writeFileSync(configPath, JSON.stringify({ origin, token }), { mode: 0o600 });
chmodSync(configPath, 0o600);

// A copy outside the repository keeps working while the checkout is updated or built.
const support = join(homedir(), 'Library', 'Application Support', 'NoteHub');
mkdirSync(support, { recursive: true });
const program = join(support, 'claude-bridge.mjs');
await build({ entryPoints: [join(import.meta.dirname, 'claude-bridge.ts')], outfile: program, bundle: true, platform: 'node', format: 'esm', target: 'node20' });

// Updating Node can remove the version used today, so the launcher looks for one every time it starts.
const launcher = join(support, 'claude-bridge.sh');
const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
writeFileSync(launcher, `#!/bin/sh
for node in /opt/homebrew/bin/node /usr/local/bin/node ${quote(process.execPath)} "$(/bin/zsh -lic 'command -v node' 2>/dev/null | tail -n 1)"; do
  [ -x "$node" ] && exec "$node" ${quote(program)}
done
echo "Node.js was not found." >&2
exit 1
`, { mode: 0o700 });
chmodSync(launcher, 0o700);

const label = 'com.notehub.claude-bridge';
const agents = join(homedir(), 'Library', 'LaunchAgents');
mkdirSync(agents, { recursive: true });
const plist = join(agents, `${label}.plist`);
const log = join(support, 'claude-bridge.log');
const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>${xml(launcher)}</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>${xml(log)}</string>
<key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`);
const domain = `gui/${userInfo().uid}`;
spawnSync('launchctl', ['bootout', `${domain}/${label}`]);
let started = spawnSync('launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
for (let attempt = 0; started.status !== 0 && attempt < 5; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 1000)); // bootout finishes asynchronously.
  started = spawnSync('launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
}
if (started.status !== 0) throw new Error(started.stderr || 'launchctl could not start the bridge.');
console.log(`Bridge running. Set on the broker:\nNOTEHUB_CLAUDE_BRIDGE_TOKEN_SHA256=${createHash('sha256').update(token).digest('hex')}`);
