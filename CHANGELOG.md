# Changelog

## 1.1.0

- feat: sweep_extract_accounts auto-detects platform (IIQ, MFSN, SmartCredit) instead of hardcoding IIQ parser
- feat: new sweep_parse_report MCP tool for importing pre-saved report text
- feat: dashboard /api/import route for file upload (PDF or text, auto-detect platform)
- fix: late payments on OPEN accounts are now flagged as disputable (were silently dropped)
- fix: late180 category added to LATE_CATEGORIES set
- fix: isNegative accounts on open accounts now flagged (were requiring closed status)

## 1.0.0

- Initial release: pull, parse, generate dispute letters
- IIQ and SmartCredit live capture
- MFSN, IIQ, SmartCredit parsers with auto-detection
- Dashboard and MCP server (5 tools)
- Affidavit of Truth template with FCRA 605B citations
