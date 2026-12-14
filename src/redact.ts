// Shared secret redaction used across every backend: the same patterns apply to
// captured stdout, captured stderr, returned assistant text, and error text.
export const SECRET_PATTERNS: RegExp[] = [
  /(Bearer\s+)[^\s"'`]+/gi,
  /((?:api[-_]?key|token|secret)\s*[:=]\s*)[^\s"'`]+/gi,
  // Provider-style raw keys: capture only the prefix so "$1[redacted]" keeps the shape.
  /\b((?:sk|pk|rk)-)[A-Za-z0-9_-]{8,}/g,
  /\b(gh[pousr]_)[A-Za-z0-9]{16,}/g,
  /\b(xox[abprs]-)[A-Za-z0-9-]{10,}/g,
  /\b(AKIA)[0-9A-Z]{16}/g,
];

export function redactSecrets(text: unknown): string {
  return SECRET_PATTERNS.reduce(
    (value: string, pattern: RegExp) => value.replace(pattern, "$1[redacted]"),
    String(text ?? ""),
  );
}
