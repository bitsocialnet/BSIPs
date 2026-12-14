import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serialize } from 'node:v8';
import { backend, command, pack } from './backend.mjs';
import { fixture } from './fixture.mjs';
import { nullifier, statement } from './statement.mjs';

function toml(value) {
  if (value instanceof Uint8Array) return JSON.stringify([...value]);
  if (Array.isArray(value)) return '[' + value.map(toml).join(',') + ']';
  return String(value);
}

function execute(dir, inputs, witness, expectedFailure) {
  const fields = Object.entries({ ...inputs, ...witness }).map(([name, value]) => name + ' = ' + toml(value));
  writeFileSync(join(dir, 'Prover.toml'), fields.join('\n') + '\n', { mode: 0o600 });
  const run = command(dir, 'nargo', ['execute', '--deny-warnings'], expectedFailure);
  assert.equal(run.ok, !expectedFailure);
  return run.ms;
}

function prove(dir, { inputs, witness }, claim) {
  const ms = execute(dir, inputs, witness(claim));
  const result = backend(dir, 'prove', [
    '-b', 'target/stealth_tip.json', '-w', 'target/stealth_tip.gz', '-k', 'target/vk', '-o', 'target',
  ]);
  const markers = Buffer.concat([
    nullifier(inputs.chain, claim.tip, claim.tipSalt),
    nullifier(inputs.chain, claim.fee, claim.feeSalt),
  ]);
  const receipt = pack(dir, inputs, markers);
  console.log('witness ' + ms + ' ms; prove ' + result.ms + ' ms');
  return receipt;
}

async function run(dir) {
  const verifier = join(dir, 'reader');
  mkdirSync(verifier);
  mkdirSync(join(dir, 'src'));
  for (const file of ['Nargo.toml', 'src/main.nr']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, file));
  }
  assert.match(command(dir, 'nargo', ['--version']).log, /nargo version = 1\.0\.0$/m);
  assert.equal(command(dir, 'bb', ['--version']).log.trim(), '6.0.0');

  // The reader derives its key from the checked-in program before any witness exists.
  const compilation = command(dir, 'nargo', ['compile', '--deny-warnings']);
  const circuit = 'target/stealth_tip.json';
  const key = backend(dir, 'write_vk', ['-b', circuit, '-o', verifier]);
  copyFileSync(join(verifier, 'vk'), join(dir, 'target/vk'));
  console.log('compile ' + compilation.ms + ' ms; key generation ' + key.ms + ' ms');
  for (const asset of ['native', 'token']) {
    console.log(asset);
    const { context, chain, claims } = await fixture(asset);
    const batch = statement(chain.window(), context);
    const [first, second] = claims;
    const receipts = [prove(dir, batch, first)];
    if (asset === 'native') {
      const witness = batch.witness(first);
      execute(dir, batch.inputs, { ...witness, fee_salt: first.tipSalt }, 'wrong payment binding');
      execute(dir, batch.inputs, { ...witness, tip_salt: first.feeSalt }, 'wrong payment binding');
      execute(dir, batch.inputs, { ...witness, esk: second.opening.esk }, 'announcement key mismatch');
      execute(dir, batch.inputs, { ...witness, fee_path: witness.tip_path }, 'fee membership');
      execute(dir, batch.inputs, { ...witness, tip_path: witness.fee_path }, 'tip membership');
      execute(dir, { ...batch.inputs, spend: batch.inputs.view }, witness, 'wrong destination');
      // Reuse either payment while replacing the other, then replace both.
      receipts.push(prove(dir, batch, { ...second, fee: first.fee, feeSalt: first.feeSalt }));
      receipts.push(prove(dir, batch, { ...first, fee: second.fee, feeSalt: second.feeSalt }));
      receipts.push(prove(dir, batch, second));
    }
    // The raw chain and its checkpoint model the reader's own data, separate from
    // the receipt. Selection of the window is fixture-wide, never per claim.
    const publicData = { raw: chain.transactions(), context, checkpoint: chain.headHash(), receipts };
    const output = execFileSync(process.execPath, [fileURLToPath(new URL('./reader.mjs', import.meta.url))], {
      cwd: verifier, input: serialize(publicData), encoding: 'utf8',
    });
    process.stdout.write(output);
  }
  console.log('All proof, replay and rejection checks passed.');
}

const dir = mkdtempSync(join(tmpdir(), 'bsips-88-'));
try {
  await run(dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
