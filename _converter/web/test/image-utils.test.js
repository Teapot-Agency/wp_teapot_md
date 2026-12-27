import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A fake Codex binary, so the tests never generate a real image.
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'fake-codex-'));
const bin = path.join(dir, 'codex');
const argsFile = path.join(dir, 'args.json');
const callsFile = path.join(dir, 'calls');
fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(callsFile)}, 'x');
fs.writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
const mode = process.env.FAKE_CODEX_MODE;
if (mode === 'fail') { console.error('no quota'); process.exit(1); }
if (mode !== 'empty') fs.writeFileSync('out.png', 'image-bytes');
`, { mode: 0o755 });
process.env.CODEX_BIN = bin;
const { generateImageWithRetry } = await import('../server/image-utils.js');

const calls = () => fs.readFileSync(callsFile, 'utf8').length;
const reset = mode => { process.env.FAKE_CODEX_MODE = mode; fs.writeFileSync(callsFile, ''); };
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('returns the image and passes the prompt as one argument', async () => {
  reset('ok');
  const prompt = 'office "; touch hacked; $(whoami)';
  const image = await generateImageWithRetry(prompt, { stylePrefix: '', aspectRatio: '4:3' });
  assert.equal(image.toString(), 'image-bytes');
  const { args, cwd } = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
  assert.ok(args.at(-1).includes(prompt));
  assert.ok(args.at(-1).includes('4:3'));
  assert.equal(args[args.indexOf('-s') + 1], 'workspace-write');
  assert.equal(calls(), 1);
  assert.equal(fs.existsSync(cwd), false, 'temporary folder is removed');
});

test('tries twice, then reports why Codex failed', async () => {
  reset('fail');
  await assert.rejects(generateImageWithRetry('x'), /after 2 attempts.*no quota/s);
  assert.equal(calls(), 2);
});

test('fails when Codex saves no image', async () => {
  reset('empty');
  await assert.rejects(generateImageWithRetry('x'), /did not save an image/);
});
