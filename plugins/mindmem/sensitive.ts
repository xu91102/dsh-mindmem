/**
 * Screen common credential formats and secret assignments before auxiliary dispatch or storage.
 * @param text - Candidate text.
 * @returns Whether to exclude the message.
 */
const literalSecret =
  /-----BEGIN\b|\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{8,}\b|\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})\b|\bAKIA[A-Z0-9]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bAIza[0-9A-Za-z_-]{35}\b|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b|:\/\/[^\s/@:]+:[^\s/@]+@/u

const bearerCredential =
  /\b[Bb][Ee][Aa][Rr][Ee][Rr]\s+(?!(?:[Tt]okens?|[Aa]uth(?:entication|orization)?|[Hh]eaders?|[Ss]chemes?|[Ff]lows?|[Mm]iddleware)\b)(?:(?=[A-Za-z0-9._~+/=-]*[\d._~+/=-])[A-Za-z0-9._~+/=-]{8,}|(?=[A-Za-z0-9._~+/=-]*[A-Z])(?=[A-Za-z0-9._~+/=-]*[a-z])[A-Za-z0-9._~+/=-]{8,}|[A-Za-z0-9._~+/=-]{20,})/u

const assignmentSecret =
  /(?:^|[^A-Za-z0-9])(?:[A-Za-z0-9_]*_)?(?:password|passwd|pwd|secret(?:[ _-]*access)?(?:[ _-]*key)?|api[ _-]*key|access[ _-]*key|private[ _-]*key|client[ _-]*secret|(?:auth|access|refresh|bearer|session|api|id)[ _-]*token|token)["']?\s*(?:=|:)\s*["']?[^\s"',;}]{3,}/iu

const proseSecret =
  /\b(?:my |the )?(?:password|passwd|api[ _-]*key|secret(?:[ _-]*key)?|access[ _-]*key|private[ _-]*key|client[ _-]*secret|token)\s+is\s+["']?(?!(?:hashed|encrypted|stored|managed|valid|validated|used|verified|checked|rotated|expired|required|optional|missing|invalid|empty|null|none|masked|redacted|set|configured|in|not|never|always|handled|generated)\b)[A-Za-z0-9._~+/=!@#$%^&*-]{4,}/iu

const zhSecret =
  /(?:密码|密钥|口令|私钥|令牌)\s*(?:[:：=]|是|为)\s*["'“”‘’]?[A-Za-z0-9._~+/=!@#$%^&*-]{4,}/u

export function sensitive(text: string): boolean {
  return literalSecret.test(text)
    || bearerCredential.test(text)
    || assignmentSecret.test(text)
    || proseSecret.test(text)
    || zhSecret.test(text)
}
