<div align="center">

# Sweep

**AI-powered dispute letter generator for credit repair.**

Download this repo into any AI model. It reads your credit report, identifies every negative item, and generates three ready-to-mail dispute letters — one per bureau — with FCRA legal citations and supporting documentation enclosed.

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

---

## Quick start — get your credit report

Sweep reads your real 3-bureau credit report. If you don't have a credit monitoring account yet:

→ **[Get your 3-bureau report for $1](https://app.myfreescorenow.com/enroll/C01B5894)**

*$1 for the 7-day trial, then $40.95/mo. Cancel anytime by phone. Affiliate link — we may earn a commission at no extra cost to you.*

Already have MyFreeScoreNow, IdentityIQ, SmartCredit, or FreezeCard? You're set.

---

## What it does

Sweep turns a credit report into dispute letters in three steps:

1. **Pull** — logs into SmartCredit or IdentityIQ and captures the full 3-bureau report.
2. **Parse** — extracts every account with per-bureau data, auto-flags negatives (charge-offs, collections, late payments, public records).
3. **Generate** — produces three dispute letter PDFs (Experian, Equifax, TransUnion), each with FCRA legal citations and supporting documentation. Print, sign, mail certified.

---

## Use with any AI model

The fastest way to use Sweep: clone this repo and add it to whatever AI model you work with. The model reads the code and tools, pulls your report, and generates your dispute letters.

### Option A — MCP tools (Claude Code, Cursor, Windsurf, etc.)

Sweep exposes 4 MCP tools any MCP-compatible AI model can call:

| Tool | What it does |
|---|---|
| `sweep_pull_iiq_report` | Log into IdentityIQ → capture the 3-bureau report as PDF |
| `sweep_pull_smartcredit_report` | Log into SmartCredit → capture the 3-bureau report |
| `sweep_extract_accounts` | Parse the report → every account with per-bureau data + auto-flagged negatives |
| `sweep_generate_letters` | Client info + dispute selections → 3 PDF dispute letters |

Add Sweep to your AI model's MCP config:

```json
{
  "mcpServers": {
    "sweep": {
      "command": "node",
      "args": ["/path/to/sweep/apps/mcp-server/src/index.ts"]
    }
  }
}
```

Then prompt your AI model:

> *"Pull my credit report from IdentityIQ (email: me@example.com, password: mypass, last4: 1234) and generate dispute letters for every negative item."*

The AI model calls Sweep's tools, reviews each negative, selects dispute reasons, and writes 3 PDFs to `letters/`. You print and mail them.

### Option B — Dashboard (no AI required)

```bash
git clone https://github.com/vantis123/sweep.git
cd sweep && npm install && npm start
```

Browser opens to `http://localhost:7879`. Enter your credit monitoring credentials, pull the report, review flagged items, and generate letters with one click.

**Testing:** Click **"Try with sample report"** on the dashboard to verify the workflow with a synthetic credit report.

> **Mac:** double-click `Run Sweep.command` after cloning — handles install + start.
>
> **Windows:** double-click `Run Sweep.bat` — same one-click experience.
>
> **First time?** Install [Node.js LTS](https://nodejs.org/en/download) first (5 minutes, one-time).

See [INSTALL.md](INSTALL.md) for the full walkthrough.

---

## How the AI model workflow works

1. Your AI model calls `sweep_pull_iiq_report` or `sweep_pull_smartcredit_report` with your credentials.
2. Sweep opens a real browser, logs in, navigates to the report, and saves it locally.
3. Your AI model calls `sweep_extract_accounts` on the saved report. Returns structured data: every account with creditor name, per-bureau status columns (TU/EX/EQ), account number, payment history, and auto-detected dispute targets.
4. Your AI model reviews the negatives, applies dispute-selection rules (only closed negatives, per-bureau status independence), and selects which items to dispute.
5. Your AI model calls `sweep_generate_letters` with your info and dispute selections. Three PDFs drop into `letters/`.
6. Print, sign, mail certified to each bureau. File an FTC identity theft report at identitytheft.gov and include it with each letter.

The MCP server includes detailed instructions that guide any AI model through this workflow automatically.

---

## What goes in each letter

Each PDF contains:

1. **Dispute letter** — addressed to the bureau, listing every disputed item with your chosen reason, ready for your signature.
2. **FCRA legal citations** — the federal statutes requiring bureaus to investigate and correct inaccurate information.
3. **Supporting documentation** — enclosures proving your identity and the basis for your dispute.

---

## Bureau mailing addresses

| Bureau | Address |
|---|---|
| Experian | PO Box 4500, Allen, TX 75013 |
| Equifax | PO Box 740256, Atlanta, GA 30374 |
| TransUnion | PO Box 2000, Chester, PA 19016 |

Send certified mail with return receipt. Keep the green card.

---

## Supported credit monitoring platforms

| Platform | Pull method | Parser |
|---|---|---|
| SmartCredit | Playwright browser automation | HTML parser with 3-bureau layout detection |
| IdentityIQ (IIQ) | Playwright browser automation | HTML + PDF parser with section-boundary guards |
| MyFreeScoreNow (MFSN) | Manual (import your report file) | Positioned PDF parser (x-coordinate bureau attribution) |

---

## Sister tool

[Bank](https://github.com/vantis123/bank) grades your credit report for business funding eligibility. Sweep generates the dispute letters that clean it up. Same toolkit, same install process.

---

## Project structure

```
sweep/
├── apps/
│   ├── dashboard/       # Local web UI (Express + vanilla JS)
│   └── mcp-server/      # MCP stdio server (4 tools)
├── packages/
│   ├── parsers/         # MFSN, SmartCredit, IIQ report parsers
│   ├── letter-engine/   # Dispute letter template + FCRA language + rendering
│   ├── playwright-flows/ # Browser automation for report capture
│   └── pdf-renderer/    # HTML → PDF via Playwright
└── letters/             # Generated dispute letters land here
```

---

## Requirements

| Requirement | Details |
|---|---|
| Node.js | v20+ (uses ESM, native fetch) |
| Platform | macOS, Linux, or WSL |
| Browser | Chromium (installed automatically by Playwright) |
| AI model | Any MCP client, or use the dashboard without one |

---

## Local-first. No cloud. No account.

Sweep runs entirely on your machine. No SaaS, no hosted service, no API keys for Sweep itself. The only network calls are to the credit monitoring platform you're already signed into.

---

MIT License · [Arvantis Tech](https://arvantis.tech)
