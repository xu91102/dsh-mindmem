/**
 * Screen common credential formats before auxiliary dispatch or storage.
 * @param text - Candidate text.
 * @returns Whether to exclude the message.
 */
export function sensitive(text: string): boolean {
  return /(?:password|passwd|secret|api[ _-]?key|token|bearer|密码|密钥|口令|私钥|令牌|-----BEGIN)/iu.test(text)
    || /(?:\bsk-|\bgh[pousr]_|github_pat_|AKIA[A-Z0-9]{16}|:\/\/[^\s/]+:[^\s/]+@)/iu.test(text)
}
