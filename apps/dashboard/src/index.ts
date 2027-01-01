/**
 * @sweep/dashboard — local Sweep dashboard.
 *
 * Single-page web app that runs on localhost. Student enters FSN/IIQ creds,
 * hits Pull. Sweep captures + parses the report. Student reviews flagged
 * negatives + personal info, picks reasons, hits Generate. Three dispute
 * letter PDFs are written to ./letters/{client}/ and returned as links.
 *
 *   npm run start    # → http://localhost:7879
 */

import express from "express";
import { resolve, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";

import {
  parseFSNAny,
  parseSmartCredit,
  looksLikeSmartCredit3B,
  parseIIQPdf,
  listIIQPdfDisputes,
  isFSNPdfFormat,
  parseFSNPDFPositioned,
  extractPdfPositionedItems,
  type PositionedItem,
} from "@sweep/parsers";
import type { CreditReport } from "@sweep/parsers";
import { readFile, writeFile as fsWriteFile } from "node:fs/promises";
import { captureFSN, captureIIQ, captureSmartCredit } from "@sweep/playwright-flows";
import {
  ACCOUNT_DISPUTE_REASONS,
  PERSONAL_INFO_DISPUTE_REASONS,
  BUREAU_CONTACTS,
  buildAffidavitInputs,
  listDisputables,
  listPersonalInfo,
  renderAffidavitHtml,
  type ClientInfo,
  type ItemSelection,
  type PersonalInfoSelection,
} from "@sweep/letter-engine";
import { renderLetterPdf } from "@sweep/pdf-renderer";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "..", "public");
const REPO_ROOT = resolve(__dirname, "..", "..", "..");
const TEMPLATES_DIR = resolve(REPO_ROOT, "packages", "letter-engine", "templates");
const FCRA_605B_PATH = resolve(TEMPLATES_DIR, "fcra-605b.pdf");
const BREACH_IMAGE_PATH = resolve(TEMPLATES_DIR, "breach-screenshot.png");
const LETTERS_DIR = resolve(REPO_ROOT, "letters");

const HOME = process.env.HOME || process.cwd();
const SANDBOX_DIR = resolve(HOME, ".sweep", "sandbox");

const PORT = Number(process.env.PORT ?? 7879);

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(express.static(PUBLIC_DIR));
app.use("/letters", express.static(LETTERS_DIR));

interface PullBody {
  platform: "fsn" | "iiq" | "smartcredit";
  username: string;
  password: string;
  last4?: string;
  clientName?: string;
  headed?: boolean;
}

interface GenerateBody {
  clientSlug: string;
  client: ClientInfo;
  itemSelections: ItemSelection[];
  personalInfoSelections: PersonalInfoSelection[];
  letterDate?: string;
  /** The platform the report was pulled from (fsn, iiq, smartcredit). */
  platform?: "fsn" | "iiq" | "smartcredit";
  /** Path to the captured credit-report PDF (from /api/pull). If supplied,
   *  /api/generate drops a copy into the client letters folder so the student
   *  has the original report alongside the dispute letters. */
  capturedReportPath?: string;
}

app.get("/api/reasons", (_req, res) => {
  res.json({
    accountReasons: ACCOUNT_DISPUTE_REASONS,
    personalInfoReasons: PERSONAL_INFO_DISPUTE_REASONS,
    bureauContacts: BUREAU_CONTACTS,
  });
});

app.get("/api/demo", (_req, res) => {
  const report = syntheticReport();
  const disputables = listDisputables(report);
  const personalInfoCandidates = listPersonalInfo(report);
  return res.json({
    ok: true,
    clientSlug: "sample-client",
    report: {
      platform: report.platform,
      reportDate: report.reportDate,
      scores: report.scores,
      summary: report.summary,
    },
    disputables,
    personalInfoCandidates,
    prefilledClient: {
      fullName: "John Q Public",
      address: "445 OAK ST",
      cityStateZip: "AUSTIN, TX 78701",
      dob: "04/12/1987",
      ssnLast4: "4271",
    },
  });
});

app.post("/api/pull", async (req, res) => {
  const body = req.body as PullBody;

  if (!body.platform || !body.username || !body.password) {
    return res.status(400).json({
      ok: false,
      stage: "validate",
      error: "platform, username, and password are required",
    });
  }

  await mkdir(SANDBOX_DIR, { recursive: true });

  try {
    const captureFn = body.platform === "smartcredit" ? captureSmartCredit : body.platform === "fsn" ? captureFSN : captureIIQ;
    const cap = await captureFn({
      username: body.username,
      password: body.password,
      last4: body.last4,
      headed: body.headed ?? true,
      sandboxDir: SANDBOX_DIR,
    });

    if (!cap.ok || cap.text.length === 0) {
      return res.status(200).json({
        ok: false,
        stage: "capture",
        error: cap.error ?? "Empty capture — login may have failed.",
        warnings: cap.warnings,
      });
    }

    const noReportReason = detectNoActiveReport(cap.text);
    if (noReportReason) {
      return res.status(200).json({
        ok: false,
        stage: "no-active-report",
        error: noReportReason,
        warnings: cap.warnings,
      });
    }

    // IIQ branch: capture is a rendered PDF (from "Print this page" → page.pdf).
    // Parse it via pdfjs-dist for positional text extraction — that's how we
    // map values to TU/EX/EQ columns even when only one bureau has the account.
    if (body.platform === "iiq" && cap.pdfPath) {
      const pdfBuffer = await readFile(cap.pdfPath);
      const iiqReport = await parseIIQPdf(new Uint8Array(pdfBuffer));
      const iiqDisputes = listIIQPdfDisputes(iiqReport);
      if (iiqReport.accounts.length === 0) {
        return res.status(200).json({
          ok: false,
          stage: "empty-parse",
          error:
            "Could not find any accounts in the credit report PDF. Verify a real 3-bureau report is visible on screen in IIQ before trying again.",
          warnings: cap.warnings,
        });
      }
      const disputables = iiqDisputes.map((d, idx) => ({
        kind: "account" as const,
        id: `iiq-${idx}-${d.bureau}`,
        bureau: d.bureau,
        creditor: d.creditor,
        category: d.category,
        detail: d.detail,
      }));
      const iiqFullName =
        iiqReport.personalInfo.fullName || (body.clientName ?? "").trim();
      return res.json({
        ok: true,
        clientSlug: slug(iiqFullName),
        capturedReportPath: cap.pdfPath, // so /api/generate can drop a copy in the client folder
        report: {
          platform: "iiq",
          reportDate: null,
          referenceNumber: null,
          totalAccounts: iiqReport.accounts.length,
          perBureauCounts: {
            transunion: iiqDisputes.filter((d) => d.bureau === "transunion").length,
            experian: iiqDisputes.filter((d) => d.bureau === "experian").length,
            equifax: iiqDisputes.filter((d) => d.bureau === "equifax").length,
          },
        },
        disputables,
        personalInfoCandidates: [], // parser doesn't surface PI dispute candidates yet — UI lets them add manually
        prefilledClient: {
          fullName: iiqFullName,
          address: iiqReport.personalInfo.street,
          cityStateZip: iiqReport.personalInfo.cityStateZip,
          dob: iiqReport.personalInfo.dateOfBirth,
          // IIQ masks SSN — fall back to whatever the user entered on the
          // login form (we already have it in `body.last4`).
          ssnLast4: body.last4 ?? "",
        },
      });
    }

    // SmartCredit branch: dedicated parser
    if (body.platform === "smartcredit") {
      const report = parseSmartCredit(cap.text);
      const totalAccounts = report.accounts.length;
      if (totalAccounts === 0) {
        return res.status(200).json({
          ok: false,
          stage: "empty-parse",
          error: "The captured SmartCredit page does not contain a parseable credit report.",
          warnings: cap.warnings,
        });
      }
      const disputables = listDisputables(report);
      const personalInfoCandidates = listPersonalInfo(report);
      const prefilledClient = prefillClient(report, (body.clientName ?? "").trim());
      if (!prefilledClient.ssnLast4 && body.last4) prefilledClient.ssnLast4 = body.last4;
      return res.json({
        ok: true,
        clientSlug: slug(prefilledClient.fullName || body.clientName || ""),
        capturedReportPath: cap.pdfPath,
        report: {
          platform: report.platform,
          reportDate: report.reportDate,
          scores: report.scores,
          summary: report.summary,
        },
        disputables,
        personalInfoCandidates,
        prefilledClient,
      });
    }

    // FSN branch: use positioned extraction when a PDF is available
    let posItems: PositionedItem[] | undefined;
    if (cap.pdfPath && isFSNPdfFormat(cap.text)) {
      try { posItems = await extractPdfPositionedItems(cap.pdfPath); } catch { /* fall back to text */ }
    }
    const report = parseFSNAny(cap.text, posItems);
    const totalAccounts = report.accounts.length;
    const totalInquiries = report.inquiries.length;
    if (totalAccounts === 0 && totalInquiries === 0) {
      return res.status(200).json({
        ok: false,
        stage: "empty-parse",
        error:
          "The captured page does not contain a parseable credit report. The most common cause is that the account does not have an active credit report pulled. Log into the platform manually, confirm a 3-bureau report is visible on screen, then try Sweep again.",
        warnings: cap.warnings,
      });
    }
    const disputables = listDisputables(report);
    const personalInfoCandidates = listPersonalInfo(report);
    const prefilledClient = prefillClient(report, (body.clientName ?? "").trim());
    // FSN reports don't surface SSN — fall back to login-form last4 if user supplied it.
    if (!prefilledClient.ssnLast4 && body.last4) prefilledClient.ssnLast4 = body.last4;
    return res.json({
      ok: true,
      clientSlug: slug(prefilledClient.fullName || body.clientName || ""),
      capturedReportPath: cap.pdfPath, // so /api/generate can drop a copy in the client folder
      report: {
        platform: report.platform,
        reportDate: report.reportDate,
        scores: report.scores,
        summary: report.summary,
      },
      disputables,
      personalInfoCandidates,
      prefilledClient,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      stage: "pipeline",
      error: (err as Error).message,
    });
  }
});

// ─── Import: accept a saved credit report file (PDF or text) ─────────
interface ImportBody {
  fileName: string;
  fileBase64: string;
  clientName?: string;
  platform?: "auto" | "fsn" | "iiq" | "smartcredit";
}

app.post("/api/import", async (req, res) => {
  const body = req.body as ImportBody;
  if (!body.fileName || !body.fileBase64) {
    return res.status(400).json({ ok: false, error: "fileName and fileBase64 are required" });
  }

  try {
    await mkdir(SANDBOX_DIR, { recursive: true });
    const buf = Buffer.from(body.fileBase64, "base64");
    const savedPath = resolve(SANDBOX_DIR, `import-${Date.now()}-${body.fileName}`);
    await fsWriteFile(savedPath, buf);

    const isPdf = body.fileName.toLowerCase().endsWith(".pdf");
    let detectedPlatform = body.platform ?? "auto";

    if (isPdf) {
      const positioned = await extractPdfPositionedItems(savedPath);
      const plainText = positioned.map((p) => p.str).join(" ");

      if (detectedPlatform === "auto") {
        if (looksLikeSmartCredit3B(plainText)) detectedPlatform = "smartcredit";
        else if (isFSNPdfFormat(plainText)) detectedPlatform = "fsn";
        else detectedPlatform = "iiq";
      }

      if (detectedPlatform === "iiq") {
        const iiqReport = await parseIIQPdf(new Uint8Array(buf));
        const iiqDisputes = listIIQPdfDisputes(iiqReport);
        if (iiqReport.accounts.length === 0) {
          return res.json({ ok: false, stage: "empty-parse", error: "No accounts found in this IIQ PDF." });
        }
        const disputables = iiqDisputes.map((d, idx) => ({
          kind: "account" as const,
          id: `iiq-${idx}-${d.bureau}`,
          bureau: d.bureau,
          creditor: d.creditor,
          category: d.category,
          detail: d.detail,
        }));
        const iiqFullName = iiqReport.personalInfo.fullName || (body.clientName ?? "").trim();
        return res.json({
          ok: true,
          clientSlug: slug(iiqFullName),
          capturedReportPath: savedPath,
          report: { platform: "iiq", reportDate: null, totalAccounts: iiqReport.accounts.length },
          disputables,
          personalInfoCandidates: [],
          prefilledClient: {
            fullName: iiqFullName,
            address: iiqReport.personalInfo.street,
            cityStateZip: iiqReport.personalInfo.cityStateZip,
            dob: iiqReport.personalInfo.dateOfBirth,
            ssnLast4: "",
          },
        });
      }

      let report: CreditReport;
      if (detectedPlatform === "smartcredit") {
        report = parseSmartCredit(plainText);
      } else {
        report = parseFSNPDFPositioned(plainText, positioned);
      }
      return respondWithCreditReport(res, report, detectedPlatform, savedPath, body.clientName);
    }

    // Text file
    const text = buf.toString("utf-8");
    if (detectedPlatform === "auto") {
      detectedPlatform = looksLikeSmartCredit3B(text) ? "smartcredit" : "fsn";
    }
    const report = detectedPlatform === "smartcredit" ? parseSmartCredit(text) : parseFSNAny(text);
    return respondWithCreditReport(res, report, detectedPlatform, savedPath, body.clientName);
  } catch (err) {
    return res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

function respondWithCreditReport(
  res: express.Response,
  report: CreditReport,
  platform: string,
  savedPath: string,
  clientName?: string,
) {
  if (report.accounts.length === 0) {
    return res.json({ ok: false, stage: "empty-parse", error: "No accounts found in the imported file." });
  }
  const disputables = listDisputables(report);
  const personalInfoCandidates = listPersonalInfo(report);
  const prefilledClient = prefillClient(report, (clientName ?? "").trim());
  return res.json({
    ok: true,
    clientSlug: slug(prefilledClient.fullName || clientName || ""),
    capturedReportPath: savedPath,
    report: {
      platform,
      reportDate: report.reportDate,
      scores: report.scores,
      summary: report.summary,
    },
    disputables,
    personalInfoCandidates,
    prefilledClient,
  });
}

app.post("/api/generate", async (req, res) => {
  const body = req.body as GenerateBody;

  if (!body.client?.fullName) {
    return res.status(400).json({ ok: false, error: "client.fullName is required" });
  }
  if (
    (body.itemSelections?.length ?? 0) === 0 &&
    (body.personalInfoSelections?.length ?? 0) === 0
  ) {
    return res.status(400).json({
      ok: false,
      error: "Select at least one item or personal-info entry before generating letters.",
    });
  }

  const clientSlug = body.clientSlug || slug(body.client.fullName);
  const outDir = resolve(LETTERS_DIR, clientSlug);
  await mkdir(outDir, { recursive: true });

  // Drop a standalone copy of the breach screenshot in the client folder
  // alongside the letters (for visual reference even though it's embedded in
  // each letter PDF too).
  if (existsSync(BREACH_IMAGE_PATH)) {
    try {
      const breachCopy = resolve(outDir, "breach-screenshot.png");
      await readFile(BREACH_IMAGE_PATH).then((buf) =>
        import("node:fs/promises").then((fs) => fs.writeFile(breachCopy, buf))
      );
    } catch {}
  }
  // Copy the captured credit-report PDF if supplied
  if (body.capturedReportPath && existsSync(body.capturedReportPath)) {
    try {
      const reportCopy = resolve(outDir, "credit-report.pdf");
      await readFile(body.capturedReportPath).then((buf) =>
        import("node:fs/promises").then((fs) => fs.writeFile(reportCopy, buf))
      );
    } catch {}
  }

  try {
    const perBureau = buildAffidavitInputs({
      report: {
        platform: body.platform ?? "fsn",
        reportDate: null,
        scores: { equifax: null, experian: null, transunion: null },
        summary: { equifax: {}, experian: {}, transunion: {} },
        accounts: [],
        inquiries: [],
        publicRecords: [],
        personalInfo: {},
        warnings: [],
        errors: [],
      },
      client: body.client,
      itemSelections: body.itemSelections ?? [],
      personalInfoSelections: body.personalInfoSelections ?? [],
      letterDate: body.letterDate,
    });

    const letters: Array<{ bureau: string; pdfUrl: string; pdfPath: string }> = [];
    const timestamp = Date.now();

    for (const { bureau, input } of perBureau) {
      const html = await renderAffidavitHtml(input);
      const fileName = `sweep-${clientSlug}-${bureau}-${timestamp}.pdf`;
      const outPath = resolve(outDir, fileName);

      await renderLetterPdf({
        html,
        fcra605bPath: FCRA_605B_PATH,
        breachImagePath: existsSync(BREACH_IMAGE_PATH) ? BREACH_IMAGE_PATH : undefined,
        outputPath: outPath,
      });

      letters.push({
        bureau,
        pdfPath: outPath,
        pdfUrl: `/letters/${clientSlug}/${fileName}`,
      });
    }

    return res.json({ ok: true, letters, outDir });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: (err as Error).message,
    });
  }
});

/**
 * Sniff the captured page text for obvious "no active report" states before
 * handing it to the parser. Returns a user-facing error string when the page
 * is clearly the IIQ/FSN landing or upsell, null when it looks like a real
 * report worth parsing.
 */
function detectNoActiveReport(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("subscription has expired") || lower.includes("renew your subscription")) {
    return "The credit-monitoring subscription is expired. Renew inside the client's account, then try Sweep again.";
  }
  if (lower.includes("we were unable to verify") || lower.includes("identity verification")) {
    return "The credit-monitoring portal is showing an identity-verification step that Sweep did not handle. Log in manually, complete the verification, leave the report visible on screen, then try Sweep again.";
  }
  // Real 3-bureau reports name every bureau dozens of times in the column headers
  // and account rows. Marketing/upsell pages name zero. A "Purchase Report" button
  // can appear on both, so don't gate on that — gate on the actual bureau-data signal.
  const bureauHits =
    Number(lower.includes("equifax")) +
    Number(lower.includes("experian")) +
    Number(lower.includes("transunion"));
  if (bureauHits < 3) {
    return `The captured page is not a 3-bureau report (found ${bureauHits} of 3 bureau names). The account may not have an active report pulled. Confirm a 3-bureau credit report is visible on screen in the portal, then try Sweep again.`;
  }
  return null;
}

function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "client"
  );
}

function prefillClient(report: ReturnType<typeof parseFSNAny>, name: string): ClientInfo {
  const pi = report.personalInfo;
  const firstOf = (m?: Partial<Record<string, string>>): string =>
    (m && (m.experian ?? m.equifax ?? m.transunion)) || "";
  const ssn = firstOf(pi.ssnLast4 as Partial<Record<string, string>>);
  const name0 = firstOf(pi.name as Partial<Record<string, string>>) || name;
  const addr = firstOf(pi.currentAddress as Partial<Record<string, string>>);
  // Address typically arrives as "123 Main St, City, ST 12345" — split on last comma.
  let address = addr;
  let cityStateZip = "";
  const lastComma = addr.lastIndexOf(",");
  if (lastComma > -1) {
    const secondLastComma = addr.lastIndexOf(",", lastComma - 1);
    if (secondLastComma > -1) {
      address = addr.slice(0, secondLastComma).trim();
      cityStateZip = addr.slice(secondLastComma + 1).trim();
    } else {
      address = addr.slice(0, lastComma).trim();
      cityStateZip = addr.slice(lastComma + 1).trim();
    }
  }
  // FSN reports 9-digit ZIPs concatenated (e.g. "FL 328215485") — keep only the 5-digit base.
  cityStateZip = cityStateZip.replace(/\b(\d{5})\d{4}\b/, "$1");
  const birthYear = firstOf(pi.birthYear as Partial<Record<string, string>>);
  return {
    fullName: name0,
    address,
    cityStateZip,
    dob: birthYear ? `01/01/${birthYear}` : "",
    ssnLast4: ssn,
  };
}

function syntheticReport(): ReturnType<typeof parseFSNAny> {
  return {
    platform: "fsn",
    reportDate: "2026-05-23",
    referenceNumber: null,
    scores: { equifax: 542, experian: 538, transunion: 551 },
    summary: {
      equifax: { totalAccounts: 8, negativeAccounts: 3, inquiries: 4 },
      experian: { totalAccounts: 8, negativeAccounts: 3, inquiries: 5 },
      transunion: { totalAccounts: 7, negativeAccounts: 2, inquiries: 3 },
    },
    accounts: [
      {
        creditor: "PORTFOLIO RECOVERY ASSOC (Original Creditor: AT&T WIRELESS)",
        category: "collection", isNegative: true,
        bureaus: {
          experian: { accountNumber: "PR-44182", accountStatus: "Collection", balance: 1247, dateOpened: "08/12/2024", paymentStatus: "In Collection" },
          equifax: { accountNumber: "PR-44182", accountStatus: "Collection", balance: 1247, dateOpened: "08/12/2024", paymentStatus: "In Collection" },
          transunion: { accountNumber: "PR-44182", accountStatus: "Collection", balance: 1247, dateOpened: "08/12/2024", paymentStatus: "In Collection" },
        },
      },
      {
        creditor: "CAPITAL ONE BANK USA",
        category: "chargeoff", isNegative: true,
        bureaus: {
          experian: { accountNumber: "517805XX", accountStatus: "Charged Off", balance: 2840, dateOpened: "03/04/2022", paymentStatus: "Charge Off" },
          equifax: { accountNumber: "517805XX", accountStatus: "Charged Off", balance: 2840, dateOpened: "03/04/2022", paymentStatus: "Charge Off" },
        },
      },
      {
        creditor: "MIDLAND CREDIT MGMT (Original Creditor: SYNCHRONY BANK)",
        category: "collection", isNegative: true,
        bureaus: {
          experian: { accountNumber: "MCM-9921", accountStatus: "Collection", balance: 612, dateOpened: "01/22/2025", paymentStatus: "In Collection" },
          transunion: { accountNumber: "MCM-9921", accountStatus: "Collection", balance: 612, dateOpened: "01/22/2025", paymentStatus: "In Collection" },
        },
      },
      {
        creditor: "CHASE CARD SERVICES",
        category: "current", isNegative: false,
        bureaus: {
          experian: { accountNumber: "414709XX", accountStatus: "Open", balance: 410, creditLimit: 4500, paymentStatus: "Current" },
          equifax: { accountNumber: "414709XX", accountStatus: "Open", balance: 410, creditLimit: 4500, paymentStatus: "Current" },
          transunion: { accountNumber: "414709XX", accountStatus: "Open", balance: 410, creditLimit: 4500, paymentStatus: "Current" },
        },
      },
    ],
    inquiries: [
      { bureau: "experian" as const, creditor: "ONEMAIN FINANCIAL", date: "2025-11-04", type: "hard" as const },
      { bureau: "experian" as const, creditor: "LENDINGTREE", date: "2025-09-21", type: "hard" as const },
      { bureau: "equifax" as const, creditor: "BEST EGG", date: "2025-10-15", type: "hard" as const },
    ],
    publicRecords: [
      { bureau: "experian" as const, type: "Civil Judgment", date: "2024-02-10", amount: 1850, status: "Satisfied" },
    ],
    personalInfo: {
      name: { experian: "JOHN Q PUBLIC", equifax: "JOHN PUBLIC", transunion: "J PUBLIC" },
      currentAddress: {
        experian: "445 OAK ST, AUSTIN, TX 78701",
        equifax: "445 OAK ST, AUSTIN, TX 78701",
        transunion: "12 OLD DRIVE, HOUSTON, TX 77002",
      },
      previousAddresses: { experian: ["88 PINE LN, DALLAS, TX 75201"] },
      employer: { experian: "ACME LOGISTICS", equifax: "ACME LOGISTICS LLC" },
      phone: { experian: "(512) 555-0143" },
      ssnLast4: { experian: "4271", equifax: "4271", transunion: "4271" },
      birthYear: { experian: "1987" },
    },
    warnings: [],
    errors: [],
  };
}

app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  Sweep dashboard running at ${url}`);
  console.log(`  Sandbox:  ${SANDBOX_DIR}`);
  console.log(`  Letters:  ${LETTERS_DIR}\n`);

  if (process.env.SWEEP_NO_OPEN !== "1" && existsSync(PUBLIC_DIR)) {
    import("node:child_process").then(({ spawn }) => {
      try {
        let cmd: string;
        let args: string[];
        if (process.platform === "win32") {
          cmd = "cmd.exe";
          args = ["/c", "start", "", url];
        } else if (process.platform === "darwin") {
          cmd = "open";
          args = [url];
        } else {
          cmd = "xdg-open";
          args = [url];
        }
        const child = spawn(cmd, args, { detached: true, stdio: "ignore", shell: false });
        child.on("error", () => {});
        child.unref();
      } catch {}
    }).catch(() => {});
  }
});
