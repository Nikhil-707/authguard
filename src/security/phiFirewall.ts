const patterns = {
  SSN: /\b\d{3}-\d{2}-\d{4}\b|(?:\bSSN[ \t]*[:#]?[ \t]*)(\d{3}[\p{Pd}\p{Zs}]?\d{2}[\p{Pd}\p{Zs}]?\d{4})\b/giu,
  MRN: /\b(?:MRN|medical record(?: number)?)[ \t]*[:#]?[ \t]*([A-Z0-9]+(?:\p{Pd}[A-Z0-9]+)*)\b/giu,
  DOB: /\b(?:DOB|date of birth)[ \t]*[:#]?[ \t]*(\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/gi,
  PHONE: /(?:\b(?:phone|tel|mobile)\s*[:#]?\s*)(\+?[\d(][\d(). -]{8,19}\d)|(?:\+1[ .-]?)?(?:\(\d{3}\)[ .-]?|\b\d{3}[ .-])\d{3}[ .-]\d{4}\b/gi,
  EMAIL: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  MEMBER_ID: /\bmember(?:[ \t]+id[ \t]*[:#]?[ \t]*|[ \t]*[:#][ \t]*)([A-Z0-9]+(?:\p{Pd}[A-Z0-9]+)*)\b|\bmember[ \t]+([A-Z]+\p{Pd}\d+)\b/giu,
  NAME: /(?:^|[|\n])[ \t]*(?:patient(?: name)?|name)(?:[ \t]*:[ \t]*|[ \t]+)([\p{L}'’-]+(?:[ \t]+[\p{L}'’-]+){1,4})(?=\s*(?:\||\n|$))/gimu,
};

type Category = keyof typeof patterns;
export const redactionCategories = Object.freeze(Object.keys(patterns) as Category[]);
type Offset = readonly [number, number];
export interface RedactionManifest {
  redactions: { category: Category; replacement: string; originalRange: Offset; sanitizedRange: Offset }[];
}

export function phiFirewall(input: string) {
  const spans = Object.entries(patterns).flatMap(([category, pattern]) =>
    [...input.matchAll(pattern)].map((match) => {
      const value = match[1] ?? match[2] ?? match[0];
      const start = match.index + match[0].lastIndexOf(value);
      return { category: category as Category, start, end: start + value.length };
    })).sort((a, b) => a.start - b.start || b.end - a.end);
  const manifest: RedactionManifest = { redactions: [] };
  const originals: string[] = [];
  const counts = new Map<Category, number>();
  let text = "";
  let cursor = 0;
  for (const { category, start, end } of spans) {
    if (start < cursor) continue;
    const count = (counts.get(category) ?? 0) + 1;
    counts.set(category, count);
    const replacement = "[REDACTED_" + category + "_" + count + "]";
    text += input.slice(cursor, start);
    const sanitizedRange = [text.length, text.length + replacement.length] as const;
    manifest.redactions.push({ category, replacement, originalRange: [start, end], sanitizedRange });
    originals.push(input.slice(start, end));
    text += replacement;
    cursor = end;
  }
  text += input.slice(cursor);

  // The original values live only in this closure. API projections never include it.
  function restore(): string {
    let restored = text;
    for (let index = manifest.redactions.length - 1; index >= 0; index--) {
      const [start, end] = manifest.redactions[index].sanitizedRange;
      restored = restored.slice(0, start) + originals[index] + restored.slice(end);
    }
    return restored;
  }
  return { text, manifest, restore };
}
