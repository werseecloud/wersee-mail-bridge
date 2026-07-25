import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

await mkdir('.secrets', { recursive: true });
await chmod('.secrets', 0o700);
const path = '.secrets/bridge-credentials.env';
const contents = [
  'BRIDGE_INBOX_USER=wersee',
  `BRIDGE_INBOX_PASSWORD=${randomBytes(24).toString('base64url')}`,
  `BRIDGE_ADMIN_TOKEN=${randomBytes(32).toString('base64url')}`,
  '',
].join('\n');
await writeFile(path, contents, { mode: 0o600 });
await chmod(path, 0o600);
console.log(`Generated inbox and API credentials in ${path} (owner read/write only).`);
