# Sweep

**AI-powered dispute letter generator for credit repair.**

Sweep reads a 3-bureau credit report, identifies every negative item, and generates three ready-to-mail dispute letters — one per bureau — with FCRA legal citations and supporting documentation enclosed. It works as an MCP server inside any AI model or as a standalone local dashboard.

## The problem

Disputing inaccurate items on a credit report means writing three separate letters with the right legal language, the right enclosures, and the right mailing addresses. Most people either pay someone to do it or copy a template that doesn't match their actual report. Sweep automates the whole thing:

- **Report capture** — Logs into SmartCredit, IdentityIQ, or imports a MyFreeScoreNow PDF
- **Auto-flagging** — Extracts every account per bureau, flags charge-offs, collections, late payments, and public records
- **Letter generation** — Produces three PDFs with FCRA citations and supporting documentation, addressed to each bureau
- **Model-agnostic** — Works with Claude Code, Codex, Cursor, Windsurf, or any MCP client
- **Local-first** — No cloud, no account, no API keys. Everything runs on your machine

## Quick start

### Step 1 — Get your 3-bureau credit report ($1)

Sweep reads your real credit report. If you don't have a credit monitoring account yet:

-> **[Get your 3-bureau report for $1](https://app.myfreescorenow.com/enroll/C01B5894)**

*$1 for the 7-day trial, then $40.95/mo. Cancel anytime by phone. Affiliate link — we may earn a commission at no extra cost to you.*

Already have MyFreeScoreNow, IdentityIQ, SmartCredit, or FreezeCard? You're set.

### Step 2 — Clone and run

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

## MCP server (for AI models)

Sweep exposes 4 tools any MCP-compatible AI model can call. Add this to your MCP config:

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

The model calls Sweep's tools, reviews each negative, selects dispute reasons, and writes 3 PDFs to `letters/`. You print and mail them.

### MCP tools

| Tool | What it does |
|---|---|
| `sweep_pull_iiq_report` | Log into IdentityIQ -> capture the 3-bureau report as PDF |
| `sweep_pull_smartcredit_report` | Log into SmartCredit -> capture the 3-bureau report |
| `sweep_extract_accounts` | Parse the report -> every account with per-bureau data + auto-flagged negatives |
| `sweep_generate_letters` | Client info + dispute selections -> 3 PDF dispute letters |

### How the AI model workflow works

1. Your AI model calls `sweep_pull_iiq_report` or `sweep_pull_smartcredit_report` with your credentials
2. Sweep opens a real browser, logs in, navigates to the report, and saves it locally
3. Your AI model calls `sweep_extract_accounts` on the saved report. Returns structured data: every account with creditor name, per-bureau status columns (TU/EX/EQ), account number, payment history, and auto-detected dispute targets
4. Your AI model reviews the negatives, applies dispute-selection rules (only closed negatives, per-bureau status independence), and selects which items to dispute
5. Your AI model calls `sweep_generate_letters` with your info and dispute selections. Three PDFs drop into `letters/`
6. Print, sign, mail certified to each bureau. File an FTC identity theft report at identitytheft.gov and include it with each letter

The MCP server includes detailed instructions that guide any AI model through this workflow automatically.

## What goes in each letter

Each PDF contains:

1. **Dispute letter** — addressed to the bureau, listing every disputed item with your chosen reason, ready for your signature
2. **FCRA legal citations** — the federal statutes requiring bureaus to investigate and correct inaccurate information
3. **Supporting documentation** — enclosures proving your identity and the basis for your dispute

## Bureau mailing addresses

| Bureau | Address |
|---|---|
| Experian | PO Box 4500, Allen, TX 75013 |
| Equifax | PO Box 740256, Atlanta, GA 30374 |
| TransUnion | PO Box 2000, Chester, PA 19016 |

Send certified mail with return receipt. Keep the green card.

## Supported platforms

| Platform | Pull method | Parser |
|---|---|---|
| SmartCredit | Playwright browser automation | HTML parser with 3-bureau layout detection |
| IdentityIQ (IIQ) | Playwright browser automation | HTML + PDF parser with section-boundary guards |
| MyFreeScoreNow (MFSN) | Manual (import your report file) | Positioned PDF parser (x-coordinate bureau attribution) |

## What's in this repo

```
sweep/
├── apps/
│   ├── dashboard/         Local web UI (Express + vanilla JS)
│   └── mcp-server/        MCP stdio server (4 tools)
├── packages/
│   ├── parsers/           MFSN, SmartCredit, IIQ report parsers
│   ├── letter-engine/     Dispute letter template + FCRA language + rendering
│   ├── playwright-flows/  Browser automation for report capture
│   └── pdf-renderer/      HTML -> PDF via Playwright
└── letters/               Generated dispute letters land here
```

## Sister tool

[Bank](https://github.com/vantis123/bank) grades your credit report for business funding eligibility. Sweep generates the dispute letters that clean it up. Same toolkit, same install process.

## Design decisions

- **Local-first, no cloud** — Reports and letters stay on your machine. No uploads, no hosted service, no API keys for Sweep itself
- **Playwright headed by default** — You see the browser log in and navigate. Headless is available but headed builds trust
- **Per-bureau independence** — An item can be negative on one bureau and clean on another. Sweep generates per-bureau dispute selections, not blanket disputes
- **FCRA legal posture** — Letters cite specific federal statutes. The template is designed for a Section 605B identity-theft posture with FTC report enclosed
- **MCP + dashboard, same engine** — Both doors run the same parsers, same letter engine, same PDF renderer. Pick the one that fits how you work
- **No LLM dependency** — The letter engine is rules-based. No API keys, no token costs, no model required to generate letters

## License

MIT

## Built by

[Arvantis Tech](https://github.com/vantis123) — Open-source AI tools for credit professionals.
