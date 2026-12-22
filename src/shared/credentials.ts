// High-confidence patterns only. Never include a matched value in diagnostics.
const keyBlock = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const bearer = /\bBearer\s+[a-zA-Z0-9._~+\/-]{12,}=*/i
const token = /\b(?:sk-[a-zA-Z0-9_-]{20,}|gh[pours]_[a-zA-Z0-9]{30,})\b/
const assignment = /\b(?:[A-Z_]*PASSWORD|API_KEY|ACCESS_TOKEN)\s*=\s*["']?[a-zA-Z0-9_+./=-]{8,}/i

export function containsCredential(text: string) {
  return keyBlock.test(text) || bearer.test(text) || token.test(text) || assignment.test(text)
}

export const credentialWarning =
  'Potential credential withheld. Revoke and rotate any exposed credentials outside chat before continuing.'
