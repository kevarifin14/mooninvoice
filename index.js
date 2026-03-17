#!/usr/bin/env node
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// ANSI colors
const c = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m', white: '\x1b[37m',
  bgBlue: '\x1b[44m', bgGreen: '\x1b[42m', bgYellow: '\x1b[43m', bgRed: '\x1b[41m',
};

const STORE = path.join(__dirname, '.invoices.json');
const MP = 'moonpay';

// -- Helpers ------------------------------------------------------------------

function load() {
  if (!fs.existsSync(STORE)) return [];
  return JSON.parse(fs.readFileSync(STORE, 'utf8'));
}

function save(invoices) {
  fs.writeFileSync(STORE, JSON.stringify(invoices, null, 2));
}

function mp(cmd) {
  const raw = execSync(`${MP} ${cmd} --json`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  // Strip trailing "Update available" noise
  const jsonStart = raw.indexOf('{') < raw.indexOf('[') && raw.indexOf('{') !== -1
    ? raw.indexOf('{')
    : raw.indexOf('[') !== -1 ? raw.indexOf('[') : raw.indexOf('{');
  return JSON.parse(raw.slice(jsonStart));
}

function parseArgs(argv) {
  const args = {}; const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      args[key] = (i + 1 < argv.length && !argv[i + 1].startsWith('--')) ? argv[++i] : true;
    } else {
      positional.push(argv[i]);
    }
  }
  return { args, positional };
}

function shortId(id) { return id.slice(-8); }

function statusBadge(status) {
  if (status === 'paid') return `${c.bgGreen}${c.white}${c.bold}  PAID  ${c.reset}`;
  if (status === 'partial') return `${c.bgYellow}${c.white}${c.bold} PARTIAL ${c.reset}`;
  return `${c.bgRed}${c.white}${c.bold} UNPAID ${c.reset}`;
}

function line(ch = '-', len = 60) { return ch.repeat(len); }

function formatUSD(n) { return `$${Number(n).toFixed(2)}`; }

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

// -- Commands -----------------------------------------------------------------

function create(args) {
  const to = args.to;
  const amount = args.amount;
  const currency = args.currency || 'USD';
  const wallet = args.wallet || 'main';
  const token = args.token || 'USDC';
  const chain = args.chain || 'solana';
  const memo = args.memo || '';

  if (!to || !amount) {
    console.log(`${c.red}Usage: node index.js create --to "Client" --amount 500 [--currency USD] [--wallet main] [--token USDC] [--chain solana] [--memo "Web dev"]${c.reset}`);
    process.exit(1);
  }

  console.log(`\n${c.cyan}${c.bold}Creating deposit link...${c.reset}\n`);

  const name = `invoice-${to.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`;
  const deposit = mp(`deposit create --name "${name}" --wallet ${wallet} --token ${token} --chain ${chain}`);

  const invoice = {
    id: deposit.id,
    to,
    amount: Number(amount),
    currency,
    token,
    chain,
    wallet,
    memo,
    status: 'unpaid',
    paidAmount: 0,
    createdAt: new Date().toISOString(),
    depositUrl: deposit.depositUrl,
    wallets: deposit.wallets,
  };

  const invoices = load();
  invoices.push(invoice);
  save(invoices);

  printInvoice(invoice);
}

function printInvoice(inv) {
  const w = 60;
  console.log(`${c.blue}${c.bold}${line('=', w)}${c.reset}`);
  console.log(`${c.bgBlue}${c.white}${c.bold}${'  MOONINVOICE'.padEnd(w)}${c.reset}`);
  console.log(`${c.blue}${c.bold}${line('=', w)}${c.reset}`);
  console.log();
  console.log(`  ${c.bold}Invoice ID:${c.reset}   ${c.cyan}${shortId(inv.id)}${c.reset}  ${c.dim}(${inv.id})${c.reset}`);
  console.log(`  ${c.bold}Bill To:${c.reset}      ${inv.to}`);
  console.log(`  ${c.bold}Amount Due:${c.reset}   ${c.yellow}${c.bold}${formatUSD(inv.amount)} ${inv.currency}${c.reset}`);
  if (inv.memo) console.log(`  ${c.bold}Memo:${c.reset}         ${inv.memo}`);
  console.log(`  ${c.bold}Settles As:${c.reset}   ${c.green}${inv.token}${c.reset} on ${c.green}${inv.chain}${c.reset}`);
  console.log(`  ${c.bold}Date:${c.reset}         ${formatDate(inv.createdAt)}`);
  console.log(`  ${c.bold}Status:${c.reset}       ${statusBadge(inv.status)}`);
  console.log();
  console.log(`  ${c.blue}${line('-', w - 4)}${c.reset}`);
  console.log(`  ${c.bold}${c.magenta}Pay on any chain — auto-converts to ${inv.token}:${c.reset}`);
  console.log();

  for (const w of inv.wallets) {
    const icon = { ethereum: 'ETH', bitcoin: 'BTC', solana: 'SOL', tron: 'TRX' }[w.chain] || w.chain.toUpperCase();
    console.log(`  ${c.cyan}${c.bold}${icon.padEnd(5)}${c.reset} ${c.dim}|${c.reset} ${w.address}`);
  }

  console.log();
  console.log(`  ${c.blue}${line('-', w.length || 56)}${c.reset}`);
  console.log(`  ${c.bold}Deposit URL:${c.reset}  ${c.dim}${inv.depositUrl}${c.reset}`);
  console.log(`${c.blue}${c.bold}${line('=', 60)}${c.reset}\n`);
}

function list() {
  const invoices = load();
  if (invoices.length === 0) {
    console.log(`\n${c.dim}No invoices yet. Create one with: node index.js create --to "Client" --amount 500${c.reset}\n`);
    return;
  }

  // Refresh payment status
  for (const inv of invoices) {
    try {
      const txs = mp(`deposit transaction list --id ${inv.id}`);
      const items = txs.items || [];
      if (items.length > 0) {
        const total = items.reduce((s, t) => s + (Number(t.destinationAmount) || 0), 0);
        inv.paidAmount = total;
        inv.status = total >= inv.amount ? 'paid' : 'partial';
        inv.transactions = items;
      }
    } catch (_) { /* skip if can't reach */ }
  }
  save(invoices);

  console.log(`\n${c.bgBlue}${c.white}${c.bold}  MOONINVOICE  ${c.reset}  ${c.dim}${invoices.length} invoice(s)${c.reset}\n`);
  console.log(`  ${c.bold}${'ID'.padEnd(10)} ${'TO'.padEnd(18)} ${'AMOUNT'.padEnd(12)} ${'TOKEN'.padEnd(8)} ${'STATUS'.padEnd(12)} DATE${c.reset}`);
  console.log(`  ${c.dim}${line('-', 72)}${c.reset}`);

  for (const inv of invoices) {
    const id = shortId(inv.id);
    const to = inv.to.length > 16 ? inv.to.slice(0, 15) + '~' : inv.to;
    const amt = formatUSD(inv.amount);
    const tok = inv.token;
    const st = inv.status === 'paid' ? `${c.green}paid${c.reset}`
             : inv.status === 'partial' ? `${c.yellow}partial${c.reset}`
             : `${c.red}unpaid${c.reset}`;
    const date = formatDate(inv.createdAt);
    console.log(`  ${c.cyan}${id.padEnd(10)}${c.reset} ${to.padEnd(18)} ${c.yellow}${amt.padEnd(12)}${c.reset} ${tok.padEnd(8)} ${st.padEnd(20)} ${c.dim}${date}${c.reset}`);
  }
  console.log();
}

function check(idFragment) {
  if (!idFragment) {
    console.log(`${c.red}Usage: node index.js check <invoice-id>${c.reset}`);
    process.exit(1);
  }

  const invoices = load();
  const inv = invoices.find(i => i.id.endsWith(idFragment) || i.id === idFragment);
  if (!inv) {
    console.log(`${c.red}Invoice not found: ${idFragment}${c.reset}`);
    process.exit(1);
  }

  console.log(`\n${c.cyan}${c.bold}Checking payment status...${c.reset}\n`);

  try {
    const txs = mp(`deposit transaction list --id ${inv.id}`);
    const items = txs.items || [];

    if (items.length === 0) {
      inv.status = 'unpaid';
      console.log(`  ${statusBadge('unpaid')}  No transactions found yet.\n`);
    } else {
      const total = items.reduce((s, t) => s + (Number(t.destinationAmount) || 0), 0);
      inv.paidAmount = total;
      inv.status = total >= inv.amount ? 'paid' : 'partial';
      inv.transactions = items;

      console.log(`  ${statusBadge(inv.status)}  ${c.bold}${inv.to}${c.reset} — ${formatUSD(inv.amount)} ${inv.currency}\n`);
      console.log(`  ${c.bold}Transactions:${c.reset}`);
      for (const tx of items) {
        const src = tx.sourceChain || tx.chain || '?';
        const amt = tx.sourceAmount || tx.amount || '?';
        const tok = tx.sourceToken || tx.token || '?';
        const dest = tx.destinationAmount || '?';
        const st = tx.status || 'unknown';
        console.log(`    ${c.dim}${src.padEnd(10)}${c.reset} ${amt} ${tok} ${c.dim}->${c.reset} ${c.green}${dest} ${inv.token}${c.reset}  [${st}]`);
      }
      console.log(`\n  ${c.bold}Total received:${c.reset} ${c.green}${total.toFixed(2)} ${inv.token}${c.reset} / ${formatUSD(inv.amount)} due\n`);
    }
  } catch (e) {
    console.log(`${c.red}Error checking status: ${e.message}${c.reset}`);
  }

  save(invoices);
  printInvoice(inv);
}

function exportCSV() {
  const invoices = load();
  if (invoices.length === 0) {
    console.log(`${c.dim}No invoices to export.${c.reset}`);
    return;
  }

  const header = 'id,to,amount,currency,token,chain,status,paid_amount,created,deposit_url';
  const rows = invoices.map(inv =>
    [inv.id, `"${inv.to}"`, inv.amount, inv.currency, inv.token, inv.chain, inv.status, inv.paidAmount, inv.createdAt, inv.depositUrl].join(',')
  );

  const csv = [header, ...rows].join('\n');
  const outPath = path.join(__dirname, 'invoices.csv');
  fs.writeFileSync(outPath, csv);
  console.log(`\n${c.green}${c.bold}Exported ${invoices.length} invoice(s) to ${outPath}${c.reset}\n`);
  console.log(`${c.dim}${csv}${c.reset}\n`);
}

// -- Main ---------------------------------------------------------------------

const argv = process.argv.slice(2);
const command = argv[0];
const { args, positional } = parseArgs(argv.slice(1));

switch (command) {
  case 'create':
    create(args);
    break;
  case 'list':
    list();
    break;
  case 'check':
    check(positional[0] || args.id);
    break;
  case 'export':
    exportCSV();
    break;
  default:
    console.log(`
${c.bgBlue}${c.white}${c.bold}  MOONINVOICE  ${c.reset}  ${c.dim}Crypto invoices powered by MoonPay${c.reset}

${c.bold}Usage:${c.reset}
  node index.js ${c.cyan}create${c.reset}  --to "Client" --amount 500 [--currency USD] [--wallet main] [--token USDC] [--chain solana] [--memo "note"]
  node index.js ${c.cyan}list${c.reset}                              Show all invoices with payment status
  node index.js ${c.cyan}check${c.reset}   <id>                      Check if an invoice has been paid
  node index.js ${c.cyan}export${c.reset}                            Export invoices as CSV

${c.bold}How it works:${c.reset}
  1. Create an invoice — a MoonPay deposit link is generated
  2. Share the deposit addresses — the payer sends ${c.bold}any${c.reset} crypto from any chain
  3. MoonPay auto-converts and delivers your preferred token to your wallet

${c.bold}Examples:${c.reset}
  ${c.dim}# Invoice a client for $500, receive USDC on Solana${c.reset}
  node index.js create --to "Acme Corp" --amount 500 --wallet main

  ${c.dim}# Check payment status${c.reset}
  node index.js check a1b2c3d4

  ${c.dim}# Export all invoices${c.reset}
  node index.js export
`);
}
