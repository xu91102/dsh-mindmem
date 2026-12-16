const literalSecret =
  /-----BEGIN\b|\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{8,}\b|\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})\b|\bAKIA[A-Z0-9]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bAIza[0-9A-Za-z_-]{35}\b|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b|:\/\/[^\s/@:]+:[^\s/@]+@/u

const bearerCredential =
  /\b[Bb][Ee][Aa][Rr][Ee][Rr]\s+(?!(?:[Tt]okens?|[Aa]uth(?:entication|orization)?|[Hh]eaders?|[Ss]chemes?|[Ff]lows?|[Mm]iddleware)(?![A-Za-z0-9._~+/=-]))(?:(?=[A-Za-z0-9._~+/=-]*[\d._~+/=-])[A-Za-z0-9._~+/=-]{8,}|(?=[A-Za-z0-9._~+/=-]*[A-Z])(?=[A-Za-z0-9._~+/=-]*[a-z])[A-Za-z0-9._~+/=-]{8,}|[A-Za-z0-9._~+/=-]{20,})/u

const assignmentSecret =
  /(?:^|[^A-Za-z0-9])(?:password|passwd|pwd|secret(?:[ _-]*access)?(?:[ _-]*key)?|api[ _-]*key|access[ _-]*key|private[ _-]*key|client[ _-]*secret|(?:auth|access|refresh|bearer|session|api|id)[ _-]*token|token)["']?\s*(?:=|:)\s*["']?[^\s"',;}]{3,}/iu

const proseSecret =
  /(?:^|[^A-Za-z0-9])(?:password|passwd|api[ _-]*key|secret(?:[ _-]*key)?|access[ _-]*key|private[ _-]*key|client[ _-]*secret|token)\s+is\s+["']?(?!(?:hashed|encrypted|stored|managed|valid|validated|used|verified|checked|rotated|expired|required|optional|missing|invalid|empty|null|none|masked|redacted|set|configured|in|not|never|always|handled|generated)(?=$|[\s,;:"']|[.!?](?:\s|$)))[A-Za-z0-9._~+/=!@#$%^&*-]{4,}/iu

const zhSecret =
  /(?:密码|密钥|口令|私钥|令牌)\s*(?:[:：=]|是|为)\s*["'“”‘’]?[^\s"'，。；,;]{4,}/u

const accessCode = /\b(?:door|entry|access|alarm|security|unlock|atm|card|bank|login)\s+(?:pin|passcode|code)\b\s*(?:(?:is|equals)\s+|[:=]\s*)["']?(?=[a-z0-9-]*\d)[a-z0-9-]{3,}\b(?!\.\d)|(?:门禁码|安全码|PIN码|验证码)\s*(?:是|为|[：:=])\s*["'“”]?[a-z0-9]{4,}(?![a-z0-9位])/iu

const authorizationHeader = /\bauthorization["']?\s*[:=]\s*["']?(?:bearer|basic)\s+\S/iu
const noteCommand = /^(?:memory|mindmem)\s+(?:set|remember)\s+(\S+)\s+\S/iu

function assigned(text: string): boolean {
  return assignmentSecret.test(text) || zhSecret.test(text)
}

/**
 * Screen common credential formats and secret assignments before auxiliary dispatch or storage.
 * @param text - Candidate text.
 * @returns Whether to exclude the message.
 */
export function sensitive(text: string): boolean {
  const plain = text.normalize('NFKC').replace(/[`“”‘’]/gu, '"')
  if (literalSecret.test(plain) || accessCode.test(plain) || authorizationHeader.test(plain)
    || bearerCredential.test(plain) || proseSecret.test(plain)) return true
  // Treat a note key as a field name, including env names and camelCase.
  const fields = plain.replace(/([a-z0-9])([A-Z])/gu, '$1_$2')
  const key = noteCommand.exec(fields)?.[1]
  return assigned(fields) || (key !== undefined && assigned(key + '=value'))
}
