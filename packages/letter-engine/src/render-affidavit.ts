import Handlebars from "handlebars";
import { readFile } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import type { Bureau } from "@sweep/parsers";
import type { BureauContact } from "./bureaus.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = resolve(__dirname, "..", "templates", "affidavit-of-truth.hbs");

// Each client has their own signature (captured once, reused on all their letters).
// Looks up assets/signatures/<client-slug>.png; falls back to signature.png so a
// letter is never unsigned. Override the dir with SWEEP_SIGNATURE_DIR.
const SIGNATURE_DIR =
  process.env.SWEEP_SIGNATURE_DIR ??
  "/Users/Krownz/kmk-report-engine/assets/signatures";

function slugName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function loadSignatureDataUri(clientName?: string): string | undefined {
  const candidates: string[] = [];
  if (clientName) candidates.push(resolve(SIGNATURE_DIR, slugName(clientName) + ".png"));
  if (process.env.SWEEP_SIGNATURE_PATH) candidates.push(process.env.SWEEP_SIGNATURE_PATH);
  candidates.push(resolve(SIGNATURE_DIR, "signature.png"));
  for (const p of candidates) {
    try {
      if (existsSync(p)) {
        return "data:image/png;base64," + readFileSync(p).toString("base64");
      }
    } catch {
      /* try next candidate */
    }
  }
  return undefined;
}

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
}

export interface AffidavitItem {
  creditor: string;
  detail: string;
  /** Retained for back-compat. Not rendered per-item anymore; the shared
   *  reason on the parent AffidavitInput is what gets shown to the bureau. */
  reasonText?: string;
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
  /** One reason that applies to every account in `items`. If omitted, we
   *  fall back to the first item's `reasonText` for back-compat. */
  sharedReason?: string;
}

export async function renderAffidavitHtml(input: AffidavitInput): Promise<string> {
  const tpl = await loadTemplate();
  const sharedReason =
    input.sharedReason ??
    input.items.find((i) => i.reasonText)?.reasonText ??
    "";
  return tpl({ ...input, sharedReason, signatureDataUri: loadSignatureDataUri(input.client.fullName) });
}

export type { Bureau };
