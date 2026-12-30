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
let demo = false, sandbox = null, link = "";
const target = () => (demo ? sandbox : BADGE);

async function retry(fn) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i === 6 || e.code === 4001 || /reject|denied/i.test(e.message)) throw e;
      say("Zama is still working. Trying again...");
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
};

const readBadge = (functionName, args, from) =>
  pub.readContract({ address: target(), abi: badgeAbi, functionName, args, account: from });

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
  $("connect").textContent = account.slice(0, 6) + "..." + account.slice(-4);
  const owner = await pub.readContract({ address: BADGE, abi: badgeAbi, functionName: "owner" });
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
  if (!demo && to.toLowerCase() === account.toLowerCase()) throw new Error("You cannot pay yourself.");
  if (!demo && !(await readBadge("approvedMerchant", [account]))) throw new Error("This wallet is not an approved merchant.");
  const allowed = await pub.readContract({ address: TOKEN, abi: tokenAbi, functionName: "isOperator", args: [account, target()] });
  if (!allowed) await send(TOKEN, tokenAbi, "setOperator", [target(), Math.floor(Date.now() / 1000) + 86400]);
  say("Encrypting the amount. This can take a while...");
  const enc = await retry(() => sdk.encrypt({
    values: [{ value, type: "euint64" }],
    contractAddress: target(),
    userAddress: account,
  }));
  await send(target(), badgeAbi, "payCommission", [to, enc.encryptedValues[0], enc.inputProof]);
  say("Private commission sent.");
}

async function unlock() {
  need();
  const handle = await readBadge("myTotal", [], account);
  let total = 0n;
  if (handle !== ZERO) {
    say("Sign to unlock your total.");
    const values = await retry(() => sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: target() }]));
    total = BigInt(values[handle]);
  }
  $("total").textContent = "$" + Number(formatUnits(total, 6)).toLocaleString("en-US");
  say("Only your wallet can unlock this.");
}

async function prove() {
  need();
  const dollars = $("level").value;
  const level = parseUnits(dollars, 6);
  const key = ["proof", target(), account, dollars].join(":");
  let handle = store.get(key); // resume an unfinished proof
  if (!handle) {
    const receipt = await send(target(), badgeAbi, "requestProof", [level]);
    const [log] = parseEventLogs({ abi: badgeAbi, logs: receipt.logs, eventName: "ProofRequested" });
    handle = log.args.handle;
    store.set(key, handle);
  }
  say("Getting Zama's signed yes or no...");
  const result = await retry(() => sdk.decryption.decryptPublicValues([handle]));
  const passed = Boolean(result.clearValues[handle]);
  try {
    await send(target(), badgeAbi, "finishProof", [account, level, passed, result.decryptionProof]);
  } catch (e) {
    if (!/reject|denied/i.test(e.message)) store.set(key, null); // stale request: start fresh next time
    throw e;
  }
  store.set(key, null);
  $("look").value = account;
  $("lookLevel").value = dollars;
  if (!demo) show("b");
  await check();
}

function setMode(on) {
  if (on && !sandbox) throw new Error("The practice demo is not published yet.");
  demo = on;
  $("modeDemo").classList.toggle("on", on);
  $("modeReal").classList.toggle("on", !on);
  document.querySelector("nav").hidden = on;
  $("total").textContent = "$\u2022\u2022\u2022";
  $("scan").href = "https://testnet.bscscan.com/address/" + target();
  $("cert").classList.toggle("practice", on);
  $("cert").classList.remove("fresh");
  $("state").textContent = "Example badge";
  $("seal").textContent = "Sealed";
  $("copy").hidden = true;
  show(on ? "d" : "a");
}

async function check() {
  const who = address("look");
  const dollars = $("lookLevel").value;
  say("Reading the blockchain...");
  const [when, count] = await Promise.all([
    readBadge("verifiedAt", [who, parseUnits(dollars, 6)]),
    readBadge("merchantCount", [who]),
  ]);
  const cert = $("cert");
  cert.className = "cert" + (demo ? " practice" : "") + (when ? "" : " none");
  void cert.offsetWidth;
  if (when) cert.classList.add("fresh");
  $("state").textContent = when ? (demo ? "Practice badge" : "Verified") : "Not proven";
  $("seal").textContent = when ? (demo ? "Practice" : "Verified") : "No seal";
  $("claim").textContent = (when ? "At least $" : "No proof yet for $") + Number(dollars).toLocaleString("en-US") + (when ? " in commissions" : "");
  const lines = [
    (demo ? "Practice payers: " : "Approved merchants who sent a payment: ") + count,
    "Wallet " + who.slice(0, 6) + "..." + who.slice(-4),
  ];
  if (when) lines.push("Proved " + new Date(Number(when) * 1000).toLocaleDateString("en-GB", { dateStyle: "medium" }));
  $("meta").replaceChildren(...lines.map((text) => {
    const p = document.createElement("p");
    p.textContent = text;
    return p;
  }));
  link = location.origin + location.pathname + "?a=" + who + "&l=" + dollars + (demo ? "&m=demo" : "");
  $("copy").hidden = false;
  $("owned").textContent = "";
  cert.scrollIntoView({ behavior: "smooth", block: "center" });
  say("");
}

const ownerMessage = (who, code) => `Proof, Not Screenshots\nI control ${who}\nVerifier code: ${code}`;

function code() {
  const value = $("code").value.trim();
  if (value.length < 4) throw new Error("Enter the checker's code (at least 4 characters).");
  return value;
}

async function signOwner() {
  need();
  const who = address("look");
  if (who.toLowerCase() !== account.toLowerCase()) throw new Error("Connect the wallet shown on this badge.");
  $("sig").value = await wallet.signMessage({ message: ownerMessage(account, code()) });
  link = location.origin + location.pathname + "?a=" + who + "&l=" + $("lookLevel").value + (demo ? "&m=demo" : "") + "&s=" + $("sig").value;
  $("copy").hidden = false;
  say("Signed. Copy the badge link and send it to the checker.");
}

async function verifyOwner() {
  const who = address("look");
  const ok = await pub.verifyMessage({ address: who, message: ownerMessage(who, code()), signature: $("sig").value.trim() }).catch(() => false);
  $("owned").textContent = ok
    ? "Confirmed: the sender controls this wallet."
    : "Not confirmed. Check the code, or ask for a new signature.";
  say("");
}

async function sample() {
  if (demo) setMode(false);
  $("look").value = "0x699d1226b2cfd7bcd42ce2d7fbc0ffefdc19e45d";
  $("lookLevel").value = "1000";
  await check();
}

async function copy() {
  await navigator.clipboard.writeText(link);
  say("Badge link copied.");
}

async function demoMint() {
  $("amt").value = "10000";
  await mint();
}

async function demoPay() {
  need();
  $("to").value = account;
  $("amt").value = "1500";
  await pay();
}

async function demoProve() {
  $("level").value = "1000";
  await prove();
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
run("sample", sample);
run("copy", copy);
run("sign", signOwner);
run("verify", verifyOwner);
run("d1", demoMint);
run("d2", demoPay);
run("d3", demoProve);
run("modeReal", async () => { setMode(false); say(""); });
run("modeDemo", async () => { setMode(true); say(""); });

async function start() {
  $("scan").href = "https://testnet.bscscan.com/address/" + BADGE;
  try {
    const data = await (await fetch("./sandbox.json", { cache: "no-store" })).json();
    if (isAddress(data.address)) sandbox = data.address;
  } catch { /* demo not deployed yet */ }
  const query = new URLSearchParams(location.search);
  if (!query.get("a")) return;
  if (query.get("m") === "demo") setMode(true);
  $("look").value = query.get("a");
  if (["100", "1000", "10000"].includes(query.get("l"))) $("lookLevel").value = query.get("l");
  if (!demo) show("b");
  $("sig").value = query.get("s") || "";
  await check();
}

start().catch((e) => say("Problem: " + (e.shortMessage || e.message)));
