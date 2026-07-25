import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import process from 'node:process';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/assets', { recursive: true });
await mkdir('dist/styles', { recursive: true });

const executable = process.platform === 'win32' ? 'tsc.cmd' : 'tsc';
const result = spawnSync(executable, ['-p', 'tsconfig.build.json'], { stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status ?? 1);

await cp('index.html', 'dist/index.html');
await cp('src/styles', 'dist/styles', { recursive: true });
await cp('src/assets', 'dist/assets', { recursive: true });
await cp('src/styles.css', 'dist/assets/styles.css');

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '__SUPABASE_URL__';
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '__SUPABASE_PUBLISHABLE_KEY__';
const config = `window.__WERSEE_MAIL_CONFIG__=${JSON.stringify({ supabaseUrl, supabasePublishableKey: publishableKey, realtime: true })};\n`;
await writeFile('dist/config.js', config, 'utf8');

const html = await readFile('dist/index.html', 'utf8');
if (!html.includes('/assets/main.js')) throw new Error('Frontend entrypoint missing from dist/index.html');
if (!html.includes('/styles/index.css')) throw new Error('Component stylesheet entrypoint missing from dist/index.html');
console.log('Wersee Mail component frontend built to dist/');
