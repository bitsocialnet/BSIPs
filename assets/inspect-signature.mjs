import { readFileSync } from 'node:fs';
import { inspectSignature } from './signature.mjs';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--comment-record')) {
  console.error('Usage: node assets/inspect-signature.mjs [--comment-record] < record.json');
  process.exitCode = 2;
} else {
  let result;
  try {
    const input = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0));
    result = inspectSignature(JSON.parse(input), args.length ? 'comment-record' : 'strict');
  } catch {
    result = { error: 'input' };
  }
  console.log(JSON.stringify(result));
  if (result.error) process.exitCode = 1;
}
