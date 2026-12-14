// Only used by the optional test:zk script. Pin both sides to the same CLI and ZK mode.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function command(cwd, program, args, expectedFailure) {
  const start = performance.now();
  const { status, stdout, stderr, error } = spawnSync(program, args, { cwd, encoding: 'utf8' });
  if (error) throw error;
  const log = stdout + stderr;
  if (status === 1 && expectedFailure && log.includes(expectedFailure)) return { ok: false };
  if (status !== 0) throw new Error(program + ' ' + args[0] + ' failed: ' + log.slice(-1500));
  return { ok: true, log, ms: Math.round(performance.now() - start) };
}

export function backend(dir, action, args, expectedFailure) {
  const crs = join(homedir(), '.bb-crs');
  mkdirSync(crs, { recursive: true });
  return command(dir, 'bb', [action, '-t', 'evm', '-c', crs, ...args], expectedFailure);
}

// All public parameters and both outputs are Noir bytes, each one encoded as
// a big-endian 32-byte field element in the CLI. Never take the input prefix
// (recipient keys, parent, chain ID and roots) from the prover.
function publicFields(inputs, markers) {
  const { chain, parent, spend, view, tip_root, fee_root } = inputs;
  const raw = Buffer.concat([chain, parent, ...spend, ...view, tip_root, fee_root, markers]);
  const fields = Buffer.alloc(raw.length * 32);
  raw.forEach((b, i) => { fields[i * 32 + 31] = b; });
  return fields;
}

export function pack(dir, inputs, markers) {
  const expected = publicFields(inputs, markers);
  if (!readFileSync(join(dir, 'target/public_inputs')).equals(expected)) throw new Error('unexpected public inputs');
  return Buffer.concat([markers, readFileSync(join(dir, 'target/proof'))]);
}

export function reader(dir) {
  const seen = new Set();
  return (inputs, receipt) => {
    // One 32-byte nullifier per transaction followed by an UltraHonk proof.
    if (receipt.length !== 64 + 9920) return 'invalid length';
    const markers = receipt.subarray(0, 64);
    writeFileSync(join(dir, 'public_inputs'), publicFields(inputs, markers));
    writeFileSync(join(dir, 'proof'), receipt.subarray(64));
    const result = backend(dir, 'verify', [
      '-k', 'vk', '-p', 'proof', '-i', 'public_inputs',
    ], 'Proof verification failed');
    if (!result.ok) return 'invalid proof';
    const tip = markers.subarray(0, 32).toString('hex');
    const fee = markers.subarray(32).toString('hex');
    if (tip === fee || seen.has(tip) || seen.has(fee)) return 'reused payment';
    seen.add(tip);
    seen.add(fee);
    return 'accepted';
  };
}
