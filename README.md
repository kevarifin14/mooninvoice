# MoonInvoice

Generate crypto invoices using MoonPay deposit links. Clients pay from any chain with any token — MoonPay auto-converts and delivers your preferred token.

## Setup

No dependencies required. Just needs the [MoonPay CLI](https://www.npmjs.com/package/@moonpay/cli) installed and authenticated.

```bash
npm i -g @moonpay/cli
moonpay auth login
```

## Usage

### Create an invoice

```bash
node index.js create --to "Acme Corp" --amount 500 --wallet main
```

Options:
- `--to` — Client name (required)
- `--amount` — Amount due (required)
- `--currency` — Fiat currency label (default: USD)
- `--wallet` — MoonPay wallet name (default: main)
- `--token` — Token to receive (default: USDC)
- `--chain` — Settlement chain (default: solana)
- `--memo` — Optional note

### List invoices

```bash
node index.js list
```

Shows all invoices with live payment status pulled from MoonPay.

### Check payment

```bash
node index.js check <invoice-id>
```

Use the short 8-char ID or full ID. Shows transaction details and whether the invoice is paid, partially paid, or unpaid.

### Export

```bash
node index.js export
```

Exports all invoices to `invoices.csv`.

## How it works

1. `create` calls `moonpay deposit create` to generate multi-chain deposit addresses
2. Share the printed addresses or deposit URL with your client
3. Client sends any crypto from Ethereum, Bitcoin, Solana, or Tron
4. MoonPay auto-converts to your chosen token (e.g., USDC) and settles to your wallet
5. `check` and `list` query `moonpay deposit transaction list` to track payments

## Storage

Invoices are stored locally in `.invoices.json`.
