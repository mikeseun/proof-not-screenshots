# Proof, Not Screenshots

**Show that you earned it. Keep what you earned private.**

Affiliates prove their commissions passed a level ($100, $1,000 or $10,000) without revealing the exact total.

- **Live app:** https://mikeseun.github.io/proof-not-screenshots/
- **A real verified testnet badge (no wallet needed):** https://mikeseun.github.io/proof-not-screenshots/?a=0x699d1226b2cfd7bcd42ce2d7fbc0ffefdc19e45d&l=1000
- **Contract (BSC Testnet):** [0x395E13c19ebA47443f724edF43841a27A4344eDb](https://testnet.bscscan.com/address/0x395E13c19ebA47443f724edF43841a27A4344eDb)

Testnet only. All money is test money. The code has not been audited.

## The problem
Income screenshots are easy to fake. Real proof, such as a dashboard or a statement, exposes far more than the person wants to share.

## How it works
1. The project owner approves a merchant.
2. The merchant pays a commission in a confidential token. The amount is encrypted.
3. The contract adds what actually moved to the affiliate's encrypted total, using Fully Homomorphic Encryption (FHE).
4. The affiliate asks: "Is my total at least this level?" The contract compares without decrypting the total.
5. Only the yes/no answer is decrypted. The contract verifies Zama's signature on it and records a pass.
6. Anyone can check the badge with a link.
7. To prove the badge is theirs, the affiliate signs a code chosen by the checker.

## Who can see what
| Data | Who can decrypt or see it |
|---|---|
| Affiliate's total | The affiliate (and the contract can compute on it) |
| Proof answer (yes/no) | Everyone |
| Badge level and date | Everyone |
| Wallet addresses, transaction timing, number of paying merchants | Everyone |

A merchant knows the amounts it pays.

## Try it
**No wallet:** tap "See a real verified badge".

**One wallet:** open the app in a wallet browser, connect, and choose **Practice demo**. You need a little tBNB on BSC Testnet for fees. The demo uses a separate sandbox contract (address in [`public/sandbox.json`](public/sandbox.json)) where you can pay yourself, so its badges are marked *Practice only* and prove nothing.

## Known limits
- **Funding can leak amounts.** Converting public tokens into confidential ones shows the converted amount. If a merchant converts exactly what it then pays, observers can guess the payment. Merchants should convert a larger balance in advance. The demo does not do this.
- **Trust in merchants.** A badge is only as good as the merchant approval process. Today one owner wallet approves merchants.
- **Merchant count.** It counts approved merchants who sent a payment, even if nothing moved because their balance was too low.
- **Scope.** Only commissions paid through this contract are counted.
- **Circular payments.** An approved merchant could pay an affiliate, get the money back and pay again, inflating the total.
- **Failed proofs are public.** They show the total is below that level.
- **Levels leak a little.** Each proof says whether the total passed that level. Levels are fixed to limit guessing.

The deployed contracts were built before the shared-base refactor. The behaviour is intended to be the same; redeploy to match the source exactly.

## Path to production
- Independent security audit
- Merchant verification and multi-signature approval
- Merchant pre-funding flow that hides payment amounts
- Mainnet relayer access

## Code
| File | What it is |
|---|---|
| `contracts/ProofBadgeBase.sol` | Shared logic |
| `contracts/ProofBadge.sol` | Main contract |
| `contracts/ProofBadgeSandbox.sol` | Practice contract |
| `index.html`, `app.js` | Web app (viem and the Zama SDK) |
| `test.mjs` | End-to-end and failure-case tests on BSC Testnet |
| `.github/workflows/` | Compile, deploy, test and publish |

## Run it yourself
1. Fork the repository.
2. Add a repository secret `DEPLOYER_KEY` holding the key of a **throwaway testnet wallet** with some tBNB.
Run **Lock versions** once before the other workflows.
3. In `.github/workflows/deploy.yml`, set `EXPECTED` to that wallet's address, then run **Deploy contract**.
4. Put the new contract address in `app.js` and `test.mjs`.
5. Run **Test contract**, then **Publish website** (Settings, Pages, Source: GitHub Actions).

Built for the BNB Chain Privacy Hackathon, Zama track.
