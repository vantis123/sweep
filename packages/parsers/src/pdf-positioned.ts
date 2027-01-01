import type { PositionedItem } from "./fsn-pdf.ts";

export async function extractPdfPositionedItems(pdfPath: string): Promise<PositionedItem[]> {
  const { readFile } = await import("node:fs/promises");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const data = new Uint8Array(await readFile(pdfPath));
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  const items: PositionedItem[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    for (const item of tc.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      items.push({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        page: p,
      });
    }
  }

  return items;
}
