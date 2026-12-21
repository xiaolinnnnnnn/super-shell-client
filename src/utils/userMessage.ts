/**
 * 面向业务用户的错误文案归一化。
 *
 * <p>界面只展示「发生了什么 + 怎么办」的中文说明；内部的 connectionId / sessionId、
 * 异常类名、框架前缀、状态码等技术细节只应写进日志。后端已经按这个约定返回文案，
 * 这里再做一层兜底，避免网络层或旧接口的原始英文消息漏到 toast / 错误占位里。
 */

/** 疑似技术细节的特征 */
const TECHNICAL_PATTERN =
  /connectionId\s*=|sessionId\s*=|agentId\s*=|terminalSessionId\s*=|\bException\b|java\.|org\.|com\.xiaolin|ADK Runner|session not found|agent not found|\bE\d{4}\b|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|TypeError|Failed to fetch|Unexpected token/i;

/** 取可展示文案：缺失或像技术细节时退回兜底文案 */
export function userFacingMessage(
  raw: string | null | undefined,
  fallback: string,
): string {
  const text = raw?.trim();
  if (!text) return fallback;
  return TECHNICAL_PATTERN.test(text) ? fallback : text;
}

/** HTTP 状态码 → 业务用户能看懂的说明 */
export function friendlyHttpStatus(status: number): string {
  if (status === 401 || status === 403) return "没有权限执行此操作";
  if (status === 404) return "服务暂时不可用，请稍后重试";
  if (status === 408) return "请求超时，请稍后重试";
  if (status >= 500) return "服务暂时不可用，请稍后重试";
  return "请求失败，请稍后重试";
}
