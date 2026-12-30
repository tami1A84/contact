// 本番で配るものを dist/ に組み立てる（Vercel が npm run build で動かす）。ガイド（.ghost）・テスト・道具は配らない。
// app/ もそのまま配る：更新の前から開いているタブが、まだ前の名前で読むことがあるため。
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { bundle } from './bundle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist');
const PUBLIC = ['manifest.webmanifest', 'sw.js', 'app', 'icons'];

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const name of PUBLIC) await cp(join(root, name), join(out, name), { recursive: true });
const named = await bundle({ root, out, build });
for (const [from, to] of named) console.log(`${from} → ${to}`);
