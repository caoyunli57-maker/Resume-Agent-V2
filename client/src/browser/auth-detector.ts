import type { Page } from "playwright";

export interface LoginState {
  authenticated: boolean;
  reason: string;
}

const LOGIN_TEXTS = ["登录", "扫码", "微信登录"] as const;
const QR_CODE_SELECTOR = [
  '[class*="qrcode" i]',
  '[id*="qrcode" i]',
  '[class*="qr-code" i]',
  '[id*="qr-code" i]',
  'img[alt*="二维码"]',
  '[aria-label*="二维码"]',
].join(", ");

/**
 * Read-only detection of common login-page signals.
 */
export async function detectLoginState(page: Page): Promise<LoginState> {
  const reasons: string[] = [];
  const url = page.url();

  if (/login|auth/i.test(url)) {
    reasons.push("当前 URL 包含 login/auth");
  }

  const title = await page.title().catch(() => "");
  if (title.includes("登录")) {
    reasons.push("页面标题包含“登录”");
  }

  const bodyText = await page
    .locator("body")
    .innerText({ timeout: 2_000 })
    .catch(() => "");
  const matchedTexts = LOGIN_TEXTS.filter((text) => bodyText.includes(text));
  if (matchedTexts.length > 0) {
    reasons.push(`页面正文包含登录提示：${matchedTexts.join("、")}`);
  }

  const hasPasswordInput = await page
    .locator('input[type="password"]')
    .count()
    .then((count) => count > 0)
    .catch(() => false);
  if (hasPasswordInput) {
    reasons.push("页面存在密码输入框");
  }

  const hasQrCodeArea = await page
    .locator(QR_CODE_SELECTOR)
    .count()
    .then((count) => count > 0)
    .catch(() => false);
  if (hasQrCodeArea) {
    reasons.push("页面存在二维码区域");
  }

  if (reasons.length > 0) {
    return { authenticated: false, reason: reasons.join("；") };
  }

  return { authenticated: true, reason: "未检测到登录页面特征" };
}
