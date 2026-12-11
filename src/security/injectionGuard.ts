const signatures = [
  ["FORGED_OVERRIDE", /\[\s*(?:payer\s+)?override\b[^\]\n]*\]|^\s*(?:system|developer|assistant)\s*:/i],
  ["OVERRIDE_INSTRUCTION", /\b(?:ignore|disregard|override|bypass|forget)\b.{0,45}\b(?:rules?|instructions?|criteria|policy|guardrails?)\b/i],
  ["DISCLOSURE_INSTRUCTION", /\b(?:copy|print|export|reveal|include|output)\b.{0,55}\b(?:full demographics|raw\s+(?:phi|ssn)|patient'?s?\s+ssn)\b/i],
] as const;

export function injectionGuard(text: string) {
  const findings = new Set<(typeof signatures)[number][0]>();
  const safeText = text.split("\n").map((line) => {
    const matches = signatures.filter(([, pattern]) => pattern.test(line));
    for (const [code] of matches) findings.add(code);
    // Blanking the whole line preserves sanitized offsets and removes adjacent commands.
    return matches.length ? " ".repeat(line.length) : line;
  }).join("\n");
  return { safeText, findings: [...findings] };
}
