// A closed, in-memory chain. No RPC transport, wallet configuration or fork.
import { readFileSync } from 'node:fs';
import { createBlock } from '@ethereumjs/block';
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common';
import { createLegacyTx, createLegacyTxFromRLP } from '@ethereumjs/tx';
import { createAccount, createAddressFromPrivateKey, createAddressFromString } from '@ethereumjs/util';
import { buildBlock, createVM } from '@ethereumjs/vm';
import { secp256k1 as ec } from '@noble/curves/secp256k1.js';
import solc from 'solc';
import { toHex } from 'viem';

const input = {
  language: 'Solidity',
  sources: { 'Fixtures.sol': { content: readFileSync(new URL('./Fixtures.sol', import.meta.url), 'utf8') } },
  settings: { evmVersion: 'cancun', outputSelection: { '*': { '*': ['evm.bytecode.object'] } } },
};
const compiled = JSON.parse(solc.compile(JSON.stringify(input)));
if (compiled.errors?.some(e => e.severity === 'error')) {
  throw new Error(compiled.errors.map(e => e.formattedMessage).join('\n'));
}
const contracts = compiled.contracts['Fixtures.sol'];

async function ledger(sender) {
  const common = createCustomCommon({ chainId: 31337 }, Mainnet, { hardfork: Hardfork.Cancun });
  const vm = await createVM({ common });
  await vm.stateManager.putAccount(sender, createAccount({ balance: 100n * 10n ** 18n }));
  let head = createBlock({ header: {
    gasLimit: 30_000_000n, baseFeePerGas: 1_000_000_000n, stateRoot: await vm.stateManager.getStateRoot(),
  } }, { common });
  const included = new Map();
  const signedTransactions = [];

  async function mine({ to, value = 0n, data = '0x' }, key) {
    const signer = createAddressFromPrivateKey(key);
    const nonce = (await vm.stateManager.getAccount(signer))?.nonce ?? 0n;
    const tx = createLegacyTx({ to, data, value, nonce, gasPrice: 2_000_000_000n, gasLimit: 500_000n }, { common }).sign(key);
    return execute(tx);
  }

  // One signed transaction per block. Only index facts obtained from the block and receipt.
  async function execute(tx) {
    if (!tx.verifySignature()) throw new Error('invalid transaction signature');
    const builder = await buildBlock(vm, { parentBlock: head, headerData: { timestamp: head.header.timestamp + 12n } });
    const result = await builder.addTransaction(tx);
    const { block } = await builder.build();
    head = block;
    const [signed] = block.transactions;
    signedTransactions.push(signed.serialize());
    const hash = toHex(signed.hash());
    const [receipt] = builder.transactionReceipts;
    included.set(hash, {
      hash, chainId: common.chainId(), from: signed.getSenderAddress().toString(), to: signed.to?.toString(),
      input: toHex(signed.data), value: signed.value, status: receipt.status, gas: result.totalGasSpent,
      logs: receipt.logs.map(([emitter, topics, data]) => ({
        address: toHex(emitter), topics: topics.map(topic => toHex(topic)), data: toHex(data),
      })),
    });
    return { hash, created: result.createdAddress?.toString() };
  }

  return {
    mine, vm, included, signedTransactions,
    headHash: () => toHex(head.hash()),
    replay: bytes => execute(createLegacyTxFromRLP(bytes, { common })),
  };
}

// Independently execute the signed transactions. The checkpoint is a trusted
// input to this toy chain, analogous to a block hash from the reader's own node.
export async function replayWindow(sender, signedTransactions, checkpoint) {
  const reader = await ledger(createAddressFromString(sender));
  for (const raw of signedTransactions) await reader.replay(raw);
  if (reader.headHash() !== checkpoint) throw new Error('untrusted chain window');
  return [...reader.included.values()];
}

export async function localChain() {
  const payer = ec.utils.randomSecretKey();
  const sender = createAddressFromPrivateKey(payer);
  const { mine, vm, included, signedTransactions, headHash } = await ledger(sender);

  async function deploy(name) {
    const { created, hash } = await mine({ data: '0x' + contracts[name].evm.bytecode.object }, payer);
    if (!created || included.get(hash).status !== 1) throw new Error('fixture deployment failed');
    return created;
  }

  return {
    payerAddress: sender.toString(),
    announcer: await deploy('LocalAnnouncer'),
    token: await deploy('LocalToken'),
    window: () => structuredClone([...included.values()]),
    lookup: hash => included.get(hash.toLowerCase()),
    balance: async address => (await vm.stateManager.getAccount(createAddressFromString(address)))?.balance ?? 0n,
    headHash,
    transactions: () => structuredClone(signedTransactions),
    send: async (request, key = payer) => (await mine(request, key)).hash,
  };
}
