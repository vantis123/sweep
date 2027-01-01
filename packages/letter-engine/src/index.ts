/**
 * @sweep/letter-engine — turns a CreditReport + the student's review choices
 * into per-bureau dispute letter inputs ready to render.
 *
 * Flow:
 *   1. listDisputables(report) → every negative item + inquiry + public record
 *   2. UI lets the student uncheck items, pick a reason per item, set personal info
 *   3. buildAffidavitInputs({ report, selections, client }) → per-bureau inputs
 *   4. renderAffidavitHtml(input) → HTML the pdf-renderer turns into a PDF page
 */

import type { Bureau, CreditReport } from "@sweep/parsers";
import { BUREAU_CONTACTS, BUREAU_ORDER } from "./bureaus.ts";
import { reasonById } from "./reasons.ts";
import { FCRA_LANGUAGE, pickRandom } from "./fcra-language.ts";
import type { AffidavitInput, AffidavitItem, AffidavitPersonalInfoItem } from "./render-affidavit.ts";

export interface ItemSelection {
  id: string;
  bureau: Bureau;
  creditor: string;
  detail: string;
  reasonId: string;
  customReasonText?: string;
  accountNumber?: string;
  balance?: number | null;
  date?: string;
  kind?: "account" | "inquiry" | "publicRecord";
}

export interface PersonalInfoSelection {
  id: string;
  bureau: Bureau;
  fieldLabel: string;
  value: string;
  reasonId: string;
  customReasonText?: string;
}

export interface ClientInfo {
  fullName: string;
  address: string;
  cityStateZip: string;
  dob: string;
  ssnLast4: string;
  ssn?: string;
}

export interface BuildLettersInput {
  report: CreditReport;
  client: ClientInfo;
  itemSelections: ItemSelection[];
  personalInfoSelections: PersonalInfoSelection[];
  letterDate?: string;
  letterType?: "initial" | "follow_up" | "section_623" | "inquiry" | "creditor_direct" | "aps";
  round?: number;
}

export interface PerBureauLetter {
  bureau: Bureau;
  input: AffidavitInput;
}

function resolveReason(reasonId: string, customText?: string, fallbackPool?: string[]): string {
  if (customText && customText.trim().length > 0) return customText.trim();
  const r = reasonById(reasonId);
  if (r) return r.text;
  if (fallbackPool && fallbackPool.length > 0) return pickRandom(fallbackPool);
  return "This item is inaccurate and must be reinvestigated under FCRA §611.";
}

function formatToday(): string {
  return new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function mapLetterType(ext?: string): string {
  const map: Record<string, string> = {
    initial: "section_611_initial",
    follow_up: "section_611_followup",
    section_623: "section_623_verification",
    inquiry: "inquiry_removal",
    creditor_direct: "creditor_direct",
    aps: "accounts_previously_disputed",
  };
  return map[ext ?? "initial"] ?? "section_611_initial";
}

export function buildAffidavitInputs(input: BuildLettersInput): PerBureauLetter[] {
  const date = input.letterDate?.trim() || formatToday();
  const externalType = input.letterType ?? "initial";
  const internalType = mapLetterType(externalType);
  const language = FCRA_LANGUAGE[internalType] ?? FCRA_LANGUAGE.section_611_initial;
  const isInquiry = externalType === "inquiry";
  const round = input.round ?? 2;

  const out: PerBureauLetter[] = [];

  for (const bureau of BUREAU_ORDER) {
    const reasonPool = isInquiry
      ? (language.inquiry_reasons ?? [])
      : (language.account_dispute_reasons ?? []);

    const items: AffidavitItem[] = input.itemSelections
      .filter((s) => s.bureau === bureau)
      .map((s) => ({
        creditor: s.creditor,
        detail: s.detail,
        accountNumber: s.accountNumber,
        balance: s.balance,
        date: s.date,
        reasonText: resolveReason(s.reasonId, s.customReasonText, reasonPool),
      }));

    const personalInfoItems: AffidavitPersonalInfoItem[] = input.personalInfoSelections
      .filter((s) => s.bureau === bureau)
      .map((s) => ({
        fieldLabel: s.fieldLabel,
        value: s.value,
        reasonText: resolveReason(s.reasonId, s.customReasonText),
      }));

    if (items.length === 0 && personalInfoItems.length === 0) continue;

    const openingParagraph = pickRandom(language.opening ?? []);

    const allCitations = language.legal_citations ?? [];
    const legalCitation1 = pickRandom(allCitations);
    const legalCitation2 = allCitations.find(
      (c) => c !== legalCitation1 && !legalCitation1.includes(c.substring(0, 40)),
    ) ?? "";

    const closingParagraph = pickRandom(language.closing ?? []);

    const roundReference = externalType === "follow_up"
      ? `This is Round ${round} of my dispute. Previous rounds have not resulted in the correction of the inaccurate information described below.`
      : undefined;

    out.push({
      bureau,
      input: {
        client: input.client,
        bureau: BUREAU_CONTACTS[bureau],
        date,
        items,
        personalInfoItems,
        isInquiryLetter: isInquiry,
        openingParagraph,
        legalCitation1,
        legalCitation2,
        closingParagraph,
        roundReference,
      },
    });
  }

  return out;
}

export { BUREAU_CONTACTS, BUREAU_ORDER } from "./bureaus.ts";
export { ACCOUNT_DISPUTE_REASONS, PERSONAL_INFO_DISPUTE_REASONS, reasonById } from "./reasons.ts";
export type { DisputeReason } from "./reasons.ts";
export { listDisputables, listPersonalInfo } from "./identify-negatives.ts";
export type { DisputableItem, PersonalInfoCandidate } from "./identify-negatives.ts";
export { renderAffidavitHtml } from "./render-affidavit.ts";
export type {
  AffidavitInput,
  AffidavitItem,
  AffidavitPersonalInfoItem,
  AffidavitClient,
} from "./render-affidavit.ts";
export { FCRA_LANGUAGE, pickRandom } from "./fcra-language.ts";
export type { ExternalLetterType, InternalLetterType } from "./fcra-language.ts";
