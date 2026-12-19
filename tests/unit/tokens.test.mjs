import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// app/tokens.css は ghost の原本のコピー。ずれたら npm run sync:tokens でそろえる。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('app/tokens.css は .ghost/materials/tokens.css と同じ', () => {
  const source = readFileSync(path.join(root, '.ghost/materials/tokens.css'), 'utf8');
  const copy = readFileSync(path.join(root, 'app/tokens.css'), 'utf8');
  assert.equal(copy, source);
});
