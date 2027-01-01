/**
 * Credit freeze status reading through SmartCredit.
 *
 * After logging in via smartcreditLogin(), navigates to the freeze/lock
 * management page and reads the current freeze status per bureau.
 * Read-only — no freeze/unfreeze toggle actions.
 */

import { sleep, snap, findVisible } from "./util.ts";
import type { FlowContext } from "./types.ts";

export type Bureau = "equifax" | "experian" | "transunion";
export type FreezeStatus = "frozen" | "unfrozen" | "locked" | "unknown";

export interface BureauFreezeState {
  bureau: Bureau;
  status: FreezeStatus;
}

export interface FreezeCardResult {
  ok: boolean;
  states: BureauFreezeState[];
  warnings: string[];
  error?: string;
}

const FREEZE_PAGE_URLS = [
  "https://member.smartcredit.com/freeze",
  "https://member.smartcredit.com/credit-lock",
  "https://member.smartcredit.com/dashboard/freeze",
  "https://member.smartcredit.com/security/freeze",
];

const BUREAU_LABELS: Record<string, Bureau> = {
  equifax: "equifax",
  experian: "experian",
  transunion: "transunion",
  "trans union": "transunion",
};

const SPA_404_PHRASES = [
  "this page doesn't exist",
  "page not found",
  "404",
];

export async function readFreezeStatus(
  ctx: FlowContext
): Promise<FreezeCardResult> {
  const nav = await navigateToFreezePage(ctx);
  if (!nav) {
    return {
      ok: false,
      states: [],
      warnings: ctx.warnings,
      error:
        "SmartCredit has no freeze/lock management page. " +
        "Checked Credit, Reports, Identity menus and /freeze — all return SPA 404. " +
        "Use the bureau websites directly to manage freezes.",
    };
  }

  await sleep(3000);

  // Detect SPA 404 on the freeze page
  const bodyText = await ctx.page.evaluate(() =>
    document.body?.innerText || ""
  );
  const bodyLower = bodyText.toLowerCase();
  if (SPA_404_PHRASES.some((p) => bodyLower.includes(p))) {
    return {
      ok: false,
      states: [],
      warnings: ctx.warnings,
      error:
        "SmartCredit freeze page returned SPA 404. " +
        "SmartCredit does not expose a freeze/lock management interface. " +
        "Use the bureau websites directly.",
    };
  }

  await snap(ctx, ctx.page, "sc-freeze-page");

  const states = await parseFreezeStates(ctx);
  return { ok: true, states, warnings: ctx.warnings };
}

async function navigateToFreezePage(
  ctx: FlowContext
): Promise<{ url: string } | null> {
  ctx.log("  -> Looking for freeze/lock management page");

  for (const text of [
    "Credit Freeze",
    "Credit Lock",
    "Freeze",
    "Security Freeze",
    "Lock & Freeze",
  ]) {
    try {
      const el = ctx.page.getByText(text, { exact: false }).first();
      if (await el.isVisible({ timeout: 1500 })) {
        ctx.log(`  -> Clicking: "${text}"`);
        await el.click();
        await sleep(4000);
        return { url: ctx.page.url() };
      }
    } catch {}
  }

  for (const url of FREEZE_PAGE_URLS) {
    try {
      ctx.log(`  -> Trying direct URL: ${url}`);
      const resp = await ctx.page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      if (resp && resp.status() < 400) {
        await sleep(4000);
        return { url: ctx.page.url() };
      }
    } catch {}
  }

  return null;
}

async function parseFreezeStates(
  ctx: FlowContext
): Promise<BureauFreezeState[]> {
  const states: BureauFreezeState[] = [];
  const bodyText = await ctx.page.evaluate(() =>
    document.body?.innerText || ""
  );
  const bodyLower = bodyText.toLowerCase();

  for (const [label, bureau] of Object.entries(BUREAU_LABELS)) {
    if (!bodyLower.includes(label)) continue;

    const status = await detectBureauFreezeStatus(ctx, bureau, bodyLower);
    states.push({ bureau, status });
  }

  const found = new Set(states.map((s) => s.bureau));
  for (const b of ["equifax", "experian", "transunion"] as Bureau[]) {
    if (!found.has(b)) {
      states.push({ bureau: b, status: "unknown" });
    }
  }

  return states;
}

async function detectBureauFreezeStatus(
  ctx: FlowContext,
  bureau: Bureau,
  bodyLower: string
): Promise<FreezeStatus> {
  const patterns: [RegExp, FreezeStatus][] = [
    [new RegExp(`${bureau}[\\s\\S]{0,80}frozen`, "i"), "frozen"],
    [new RegExp(`${bureau}[\\s\\S]{0,80}locked`, "i"), "locked"],
    [new RegExp(`${bureau}[\\s\\S]{0,80}unfrozen`, "i"), "unfrozen"],
    [new RegExp(`${bureau}[\\s\\S]{0,80}unlocked`, "i"), "unfrozen"],
    [new RegExp(`${bureau}[\\s\\S]{0,80}active`, "i"), "unfrozen"],
    [new RegExp(`frozen[\\s\\S]{0,80}${bureau}`, "i"), "frozen"],
    [new RegExp(`unlocked[\\s\\S]{0,80}${bureau}`, "i"), "unfrozen"],
  ];

  for (const [pattern, status] of patterns) {
    if (pattern.test(bodyLower)) return status;
  }

  try {
    const toggled = await ctx.page.evaluate((b: string) => {
      const els = Array.from(document.querySelectorAll("*")).filter(
        (el) =>
          (el.textContent || "").toLowerCase().includes(b) &&
          el.querySelector('input[type="checkbox"], [role="switch"], .toggle')
      );
      for (const el of els) {
        const checkbox = el.querySelector(
          'input[type="checkbox"]'
        ) as HTMLInputElement | null;
        if (checkbox) return checkbox.checked ? "frozen" : "unfrozen";
        const toggle = el.querySelector('[role="switch"], .toggle');
        if (toggle) {
          const checked =
            toggle.getAttribute("aria-checked") === "true" ||
            toggle.classList.contains("active") ||
            toggle.classList.contains("on");
          return checked ? "frozen" : "unfrozen";
        }
      }
      return null;
    }, bureau);
    if (toggled) return toggled as FreezeStatus;
  } catch {}

  return "unknown";
}
