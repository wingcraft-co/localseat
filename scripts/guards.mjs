// Diagnostics name the rule/file only: never echo an offending value.
const forbidden = [
  ["local path", /(?:\/(?:Users|home)\/[^\s/]+\/|[A-Za-z]:\\Users\\)/i],
  ["private key", /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],
  [
    "credential",
    /(?:AIza[\w-]{35}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{32,})/,
  ],
  [
    "secret assignment",
    /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\b["']?\s*[:=]\s*["'][^"'\s]{8,}/i,
  ],
];
export function scan(text, file, data = false) {
  for (const [rule, re] of forbidden) {
    if (re.test(text)) throw Error(`${file}: ${rule}`);
  }
  if (
    data &&
    /(?:<\/?[a-z][^>]*>|"(?:photoName|formattedAddress|rating|userRatingCount|reviews|aggregateRating)"\s*:)/i.test(
      text,
    )
  )
    throw Error(`${file}: HTML or forbidden provider field`);
}
