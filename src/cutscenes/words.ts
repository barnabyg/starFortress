const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
] as const;
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** A whole number from 0 to 9999 in words, as an officer would say it ("thirty-eight"). */
export function numberWords(n: number): string {
  const value = Math.max(0, Math.round(n));
  if (value >= 10_000) return String(value);
  if (value < 20) return ONES[value] ?? String(value);
  if (value < 100) {
    const tens = TENS[Math.floor(value / 10)] ?? "";
    const ones = value % 10;
    return ones === 0 ? tens : `${tens}-${ONES[ones] ?? ""}`;
  }
  const big = value < 1_000 ? 100 : 1_000;
  const unit = big === 100 ? "hundred" : "thousand";
  const head = `${numberWords(Math.floor(value / big))} ${unit}`;
  const rest = value % big;
  return rest === 0 ? head : `${head}${rest < 100 ? " and" : ""} ${numberWords(rest)}`;
}

/** Engagement clock as "T+mm:ss.t". */
export function clockLabel(seconds: number): string {
  const tenths = Math.max(0, Math.floor(seconds * 10));
  const mm = Math.floor(tenths / 600);
  const ss = Math.floor((tenths % 600) / 10);
  return `T+${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(tenths % 10)}`;
}
