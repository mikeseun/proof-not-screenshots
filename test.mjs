// End-to-end test on BSC testnet. Uses test money only.
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, parseEventLogs } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import * as zamaChains from "@zama-fhe/sdk/chains";

const RPC = "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const BADGE = "0x395E13c19ebA47443f724edF43841a27A4344eDb";
const TOKEN = "0xbD875FBC6048461f703691793049Da082CeF9e78";

const badgeAbi = parseAbi([
  "function setMerchant(address,bool)",
  "function payCommission(address,bytes32,bytes)",
  "function myTotal() view returns (bytes32)",
  "function requestProof(uint64)",
  "function finishProof(address,uint64,bool,bytes)",
  "function merchantCount(address) view returns (uint256)",
  "function verifiedAt(address,uint64) view returns (uint256)",
  "event ProofRequested(address indexed affiliate, uint64 level, bytes32 handle)",
]);
const tokenAbi = parseAbi([
  "function underlying() view returns (address)",
  "function wrap(address,uint256)",
  "function setOperator(address,uint48)",
]);
const erc20Abi = parseAbi([
  "function mint(address,uint256)",
  "function approve(address,uint256) returns (bool)",
]);

const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

const preset = Object.values(zamaChains).find((c) => c && c.id === 97);
if (!preset) {
  console.log("Available Zama presets:", Object.keys(zamaChains).join(", "));
  throw new Error("No BSC testnet preset in this SDK version");
}

function user(key) {
  const account = privateKeyToAccount(key);
  const wallet = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
  const chain = { ...preset, network: RPC };
  const sdk = new ZamaSDK(createConfig({
    chains: [chain], publicClient, walletClient: wallet,
    storage: memoryStorage, relayers: { [chain.id]: node() },
  }));
  return { account, wallet, sdk, address: account.address };
}

async function send(who, address, abi, functionName, args) {
  const hash = await who.wallet.writeContract({ address, abi, functionName, args });
  const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== "success") throw new Error(functionName + " failed: " + hash);
  console.log("OK", functionName, hash);
  return receipt;
}

async function retry(label, fn) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i === 6) throw e;
      console.log("Waiting for", label, "...");
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}

const read = (functionName, args, account) =>
  publicClient.readContract({ address: BADGE, abi: badgeAbi, functionName, args, account });

async function prove(affiliate, level) {
  const receipt = await send(affiliate, BADGE, badgeAbi, "requestProof", [level]);
  const [log] = parseEventLogs({ abi: badgeAbi, logs: receipt.logs, eventName: "ProofRequested" });
  const handle = log.args.handle;
  const result = await retry("decryption", () => affiliate.sdk.decryption.decryptPublicValues([handle]));
  const passed = Boolean(result.clearValues[handle]);
  await send(affiliate, BADGE, badgeAbi, "finishProof",
    [affiliate.address, level, passed, result.decryptionProof]);
  return passed;
}

function check(label, ok) {
  console.log(ok ? "PASS:" : "FAIL:", label);
  if (!ok) throw new Error("Test failed: " + label);
}

async function main() {
  let key = process.env.DEPLOYER_KEY.trim();
  if (!key.startsWith("0x")) key = "0x" + key;
  const merchant = user(key);
  const affiliate = user(generatePrivateKey());
  console.log("Merchant:", merchant.address);
  console.log("Test affiliate:", affiliate.address);

  const gasHash = await merchant.wallet.sendTransaction({ to: affiliate.address, value: parseEther("0.005") });
  await publicClient.waitForTransactionReceipt({ hash: gasHash, confirmations: 2 });

  const amount = 1500_000000n;
  const usdc = await publicClient.readContract({ address: TOKEN, abi: tokenAbi, functionName: "underlying" });
  await send(merchant, usdc, erc20Abi, "mint", [merchant.address, amount]);
  await send(merchant, usdc, erc20Abi, "approve", [TOKEN, amount]);
  await send(merchant, TOKEN, tokenAbi, "wrap", [merchant.address, amount]);

  await send(merchant, BADGE, badgeAbi, "setMerchant", [merchant.address, true]);
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  await send(merchant, TOKEN, tokenAbi, "setOperator", [BADGE, expiry]);

  const enc = await retry("encryption", () => merchant.sdk.encrypt({
    values: [{ value: amount, type: "euint64" }],
    contractAddress: BADGE,
    userAddress: merchant.address,
  }));
  await send(merchant, BADGE, badgeAbi, "payCommission",
    [affiliate.address, enc.encryptedValues[0], enc.inputProof]);

  const handle = await read("myTotal", [], affiliate.address);
  const values = await retry("private total", () =>
    affiliate.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: BADGE }]));
  check("affiliate privately sees 1,500", BigInt(values[handle]) === amount);
  check("one merchant counted", (await read("merchantCount", [affiliate.address])) === 1n);

  check("$1,000 level is verified", (await prove(affiliate, 1000_000000n)) === true);
  check("$10,000 level is NOT verified", (await prove(affiliate, 10000_000000n)) === false);
  check("badge saved onchain", (await read("verifiedAt", [affiliate.address, 1000_000000n])) > 0n);
  check("no false badge saved", (await read("verifiedAt", [affiliate.address, 10000_000000n])) === 0n);

  const ZERO = "0x" + "0".repeat(64);
  const reverts = async (label, who, functionName, args, reason = "") => {
    try {
      await publicClient.simulateContract({ address: BADGE, abi: badgeAbi, functionName, args, account: who.account });
    } catch (e) { return check(label, String(e.message).includes(reason)); }
    check(label, false);
  };
  await reverts("unapproved merchant blocked", affiliate, "payCommission", [merchant.address, ZERO, "0x"], "Merchant not approved");
  await reverts("self-payment blocked", merchant, "payCommission", [merchant.address, ZERO, "0x"], "Cannot pay yourself");
  await reverts("unknown level blocked", affiliate, "requestProof", [5n], "Unknown level");
  await reverts("proof without commissions blocked", merchant, "requestProof", [100_000000n], "No commissions yet");
  await reverts("replayed proof blocked", affiliate, "finishProof", [affiliate.address, 1000_000000n, true, "0x"], "Nothing pending");

  const receipt = await send(affiliate, BADGE, badgeAbi, "requestProof", [100_000000n]);
  const [log] = parseEventLogs({ abi: badgeAbi, logs: receipt.logs, eventName: "ProofRequested" });
  const res = await retry("decryption", () => affiliate.sdk.decryption.decryptPublicValues([log.args.handle]));
  await reverts("forged answer blocked", affiliate, "finishProof", [affiliate.address, 100_000000n, false, res.decryptionProof]);

  const tooMuch = 10n ** 15n;
  const big = await retry("encryption", () => merchant.sdk.encrypt({
    values: [{ value: tooMuch, type: "euint64" }], contractAddress: BADGE, userAddress: merchant.address }));
  await send(merchant, BADGE, badgeAbi, "payCommission", [affiliate.address, big.encryptedValues[0], big.inputProof]);
  const after = await read("myTotal", [], affiliate.address);
  const now = await retry("private total", () =>
    affiliate.sdk.decryption.decryptValues([{ encryptedValue: after, contractAddress: BADGE }]));
  check("unfunded payment adds nothing", BigInt(now[after]) === amount);

  console.log("ALL TESTS PASSED");
  merchant.sdk.terminate();
  affiliate.sdk.terminate();
}

main().then(() => process.exit(0)).catch((e) => {
  console.error("ERROR:", e.shortMessage || e.message);
  if (e.cause) console.error("CAUSE:", e.cause.shortMessage || e.cause.message);
  process.exit(1);
});
