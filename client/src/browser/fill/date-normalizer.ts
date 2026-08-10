export type DateControlHint = "date_picker" | "month_picker";

export interface NormalizedDateResult {
  success: boolean;
  value: string;
  reason: string;
}

function isValidDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

export function normalizeDate(
  input: string,
  controlHint: DateControlHint,
): NormalizedDateResult {
  const text = input.normalize("NFKC").trim();
  // 兼容知识库的 "2024.09" / "2024年9月" / "2024-09-01" 等写法。
  const match = text.match(
    /^(\d{4})(?:\s*(?:-|\/|\.|年)\s*)(\d{1,2})(?:(?:\s*(?:-|\/|\.|月)\s*)(\d{1,2})\s*日?)?\s*月?$/u,
  );
  if (!match) {
    return { success: false, value: "", reason: "unsupported_date_format" };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12) {
    return { success: false, value: "", reason: "unsupported_date_format" };
  }

  const yearText = String(year).padStart(4, "0");
  const monthText = String(month).padStart(2, "0");
  if (controlHint === "month_picker") {
    if (day !== null && !isValidDate(year, month, day)) {
      return { success: false, value: "", reason: "unsupported_date_format" };
    }
    return { success: true, value: `${yearText}-${monthText}`, reason: "normalized" };
  }

  // date_picker 常见只给 年月（如教育 2024.09），缺日默认取 1，
  // 让原生 <input type=date> 也能落值。
  const effectiveDay = day === null ? 1 : day;
  if (!isValidDate(year, month, effectiveDay)) {
    return { success: false, value: "", reason: "unsupported_date_format" };
  }
  return {
    success: true,
    value: `${yearText}-${monthText}-${String(effectiveDay).padStart(2, "0")}`,
    reason: "normalized",
  };
}
