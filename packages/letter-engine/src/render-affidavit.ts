import Handlebars from "handlebars";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import type { Bureau } from "@sweep/parsers";
import type { BureauContact } from "./bureaus.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = resolve(__dirname, "..", "templates", "affidavit-of-truth.hbs");

let cachedTemplate: HandlebarsTemplateDelegate | null = null;

async function loadTemplate(): Promise<HandlebarsTemplateDelegate> {
  if (cachedTemplate) return cachedTemplate;
  const src = await readFile(TEMPLATE_PATH, "utf8");
  cachedTemplate = Handlebars.compile(src);
  return cachedTemplate;
}

export interface AffidavitClient {
  fullName: string;
  address: string;
  cityStateZip: string;
  dob: string;
  ssnLast4: string;
  ssn?: string;
}

export interface AffidavitItem {
  creditor: string;
  detail: string;
  reasonText?: string;
  accountNumber?: string;
  balance?: number | null;
  date?: string;
}

export interface AffidavitPersonalInfoItem {
  fieldLabel: string;
  value: string;
  reasonText: string;
}

export interface AffidavitInput {
  client: AffidavitClient;
  bureau: BureauContact;
  date: string;
  items: AffidavitItem[];
  personalInfoItems: AffidavitPersonalInfoItem[];
  sharedReason?: string;
  isInquiryLetter?: boolean;
  openingParagraph?: string;
  legalCitation1?: string;
  legalCitation2?: string;
  closingParagraph?: string;
  roundReference?: string;
}

Handlebars.registerHelper("formatBalance", function (val: number | null | undefined) {
  if (val === null || val === undefined) return "";
  return "$" + Number(val).toLocaleString();
});

Handlebars.registerHelper("maskAccount", function (val: string | undefined) {
  if (!val) return "";
  const digits = val.replace(/\D/g, "");
  if (digits.length <= 4) return val;
  return "xxxx-" + digits.slice(-4);
});

export async function renderAffidavitHtml(input: AffidavitInput): Promise<string> {
  const tpl = await loadTemplate();
  const sharedReason =
    input.sharedReason ??
    input.items.find((i) => i.reasonText)?.reasonText ??
    "";
  return tpl({ ...input, sharedReason });
}

export type { Bureau };
