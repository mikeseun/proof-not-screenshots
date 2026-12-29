import { createPublicClient, createWalletClient, custom, http, parseAbi, parseEventLogs, parseUnits, formatUnits, isAddress } from "viem";
import { bscTestnet } from "viem/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";
import * as zamaChains from "@zama-fhe/sdk/chains";

const RPC = "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const BADGE = "0x395E13c19ebA47443f724edF43841a27A4344eDb";
const TOKEN = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const ZERO = "0x" + "0".repeat(64);

const badgeAbi = parseAbi([
  "function owner() view returns (address)",
  "function approvedMerchant(address) view returns (bool)",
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
  "function isOperator(address,address) view returns (bool)",
]);
const erc20Abi = parseAbi([
  "function mint(address,uint256)",
  "function approve(address,uint256) returns (bool)",
]);

const $ = (id) => document.getElementById(id);
const say = (text) => { $("status").textContent = text; };
const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
let account, wallet, sdk;

const readBadge = (functionName, args, from) =>
  pub.readContract({ address: BADGE, abi: badgeAbi, functionName, args, account: from });

function show(tab) {
  document.querySelectorAll("section").forEach((s) => s.classList.toggle("on", s.id === tab));
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
}

function need() {
  if (!sdk) throw new Error("Connect your wallet first.");
}

function address(id) {
  const value = $(id).value.trim();
  if (!isAddress(value)) throw new Error("Enter a valid 0x wallet address.");
  return value;
}

function amount() {
  const value = $("amt").value;
  if (!(Number(value) > 0)) throw new Error("Enter an amount above 0.");
  return parseUnits(value, 6);
}

async function send(contract, abi, functionName, args) {
  say("Confirm in your wallet: " + functionName);
  const hash = await wallet.writeContract({ address: contract, abi, functionName, args });
  say("Waiting for the blockchain...");
  const receipt = await pub.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== "success") throw new Error(functionName + " failed.");
  return receipt;
}

async function connect() {
  const provider = window.ethereum || window.bitkeep?.ethereum;
  if (!provider) throw new Error("Open this page inside your wallet app's browser.");
  [account] = await provider.request({ method: "eth_requestAccounts" });
  wallet = createWalletClient({ account, chain: bscTestnet, transport: custom(provider) });
  try {
    await wallet.switchChain({ id: 97 });
  } catch {
    await wallet.addChain({ chain: bscTestnet });
    await wallet.switchChain({ id: 97 });
  }
  const preset = Object.values(zamaChains).find((c) => c && c.id === 97);
  if (!preset) throw new Error("Zama testnet settings not found.");
  const chain = { ...preset, network: RPC };
  sdk = new ZamaSDK(createConfig({
    chains: [chain], publicClient: pub, walletClient: wallet,
    storage: memoryStorage, relayers: { [chain.id]: web({ offloadEncrypt: false }) },
  }));
  $("who").textContent = "Connected: " + account;
  const owner = await readBadge("owner", []);
  $("ownerBox").hidden = owner.toLowerCase() !== account.toLowerCase();
  provider.on?.("accountsChanged", () => location.reload());
  say("Wallet connected.");
}

async function approve() {
  need();
  await send(BADGE, badgeAbi, "setMerchant", [address("newShop"), true]);
  say("Merchant approved.");
}

async function mint() {
  need();
  const value = amount();
  const usd = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "underlying" });
  await send(usd, erc20Abi, "mint", [account, value]);
  await send(usd, erc20Abi, "approve", [TOKEN, value]);
  await send(TOKEN, tokenAbi, "wrap", [account, value]);
  say("Private test dollars ready.");
}

async function pay() {
  need();
  const to = address("to");
  const value = amount();
  if (to.toLowerCase() === account.toLowerCase()) throw new Error("You cannot pay yourself.");
  if (!(await readBadge("approvedMerchant", [account]))) throw new Error("This wallet is not an approved merchant.");
  const allowed = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "isOperator", args: [account, BADGE] });
  if (!allowed) await send(TOKEN, tokenAbi, "setOperator", [BADGE, Math.floor(Date.now() / 1000) + 86400]);
  say("Encrypting the amount. This can take a while...");
  const enc = await sdk.encrypt({
    values: [{ value, type: "euint64" }],
    contractAddress: BADGE,
    userAddress: account,
  });
  await send(BADGE, badgeAbi, "payCommission", [to, enc.encryptedValues[0], enc.inputProof]);
  say("Private commission sent.");
}

async function unlock() {
  need();
  const handle = await readBadge("myTotal", [], account);
  let total = 0n;
  if (handle !== ZERO) {
    say("Sign to unlock your total.");
    const values = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: BADGE }]);
    total = BigInt(values[handle]);
  }
  $("total").textContent = "$" + Number(formatUnits(total, 6)).toLocaleString("en-US");
  say("Only your wallet can unlock this.");
}

async function prove() {
  need();
  const dollars = $("level").value;
  const level = parseUnits(dollars, 6);
  const receipt = await send(BADGE, badgeAbi, "requestProof", [level]);
  const [log] = parseEventLogs({ abi: badgeAbi, logs: receipt.logs, eventName: "ProofRequested" });
  say("Getting Zama's signed yes or no...");
  const result = await sdk.decryption.decryptPublicValues([log.args.handle]);
  const passed = Boolean(result.clearValues[log.args.handle]);
  await send(BADGE, badgeAbi, "finishProof", [account, level, passed, result.decryptionProof]);
  $("look").value = account;
  $("lookLevel").value = dollars;
  show("b");
  await check();
}

async function check() {
  const who = address("look");
  const dollars = $("lookLevel").value;
  say("Reading the blockchain...");
  const [when, count] = await Promise.all([
    readBadge("verifiedAt", [who, parseUnits(dollars, 6)]),
    readBadge("merchantCount", [who]),
  ]);
  const box = $("badge");
  box.className = "badge" + (when ? " yes" : "");
  box.replaceChildren();
  const add = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    box.append(el);
  };
  add("div", when ? "✅ Verified" : "No proof", "big");
  add("p", "Level: $" + Number(dollars).toLocaleString("en-US") + " or more");
  add("p", "Approved merchants who sent a payment: " + count);
  if (when) add("p", "Proved on " + new Date(Number(when) * 1000).toLocaleDateString("en-GB", { dateStyle: "medium" }));
  add("p", who);
  const link = document.createElement("a");
  link.href = location.pathname + "?a=" + who + "&l=" + dollars;
  link.textContent = "Shareable badge link";
  $("share").replaceChildren(link);
  say("");
}

function run(button, action) {
  $(button).onclick = async () => {
    const buttons = document.querySelectorAll("button:not(nav button)");
    buttons.forEach((b) => (b.disabled = true));
    try { await action(); }
    catch (e) { console.error(e); say("Problem: " + (e.shortMessage || e.message)); }
    finally { buttons.forEach((b) => (b.disabled = false)); }
  };
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => show(b.dataset.t)));
run("connect", connect);
run("approve", approve);
run("mint", mint);
run("pay", pay);
run("show", unlock);
run("prove", prove);
run("check", check);

const query = new URLSearchParams(location.search);
if (query.get("a")) {
  $("look").value = query.get("a");
  if (["100", "1000", "10000"].includes(query.get("l"))) $("lookLevel").value = query.get("l");
  show("b");
  check().catch((e) => say("Problem: " + e.message));
}
