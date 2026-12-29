# Proof, Not Screenshots

Prove your affiliate earnings without revealing the amount.

> Status: in development for the BNB Chain Privacy Hackathon (Zama track).

## The problem
Income screenshots are easy to fake, and real proof
exposes private financial details.

## The solution
1. Approved merchants pay commissions with encrypted amounts.
2. The contract keeps an encrypted total for each affiliate.
3. The affiliate chooses a level, such as $1,000 or more.
4. A public badge shows whether that level was reached.

## Privacy
**Hidden:** commission amounts and earnings totals.

**Public:** wallet addresses, transaction timing,
the chosen level and the badge result.

## Known limits
- Only counts commissions paid through this app.
- Trust depends on how merchants are approved.
- Fixed levels limit guessing, but each result still
  reveals something about the total.
- Converting public tokens to private ones shows
  the converted amount.

## Built with
Zama Protocol (FHE) on BSC Testnet.

## Live on BSC Testnet
Contract: [0x395E13c19ebA47443f724edF43841a27A4344eDb](https://testnet.bscscan.com/address/0x395E13c19ebA47443f724edF43841a27A4344eDb)

Demo page (sample data, not yet connected to the contract):
https://mikeseun.github.io/proof-not-screenshots/
