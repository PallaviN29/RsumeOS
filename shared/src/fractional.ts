// Base-36 fractional indexing for deterministic list ordering across offline devices.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function charToVal(c: string): number {
  const idx = DIGITS.indexOf(c);
  return idx === -1 ? 0 : idx;
}

export function generateKeyBetween(a: string | null | undefined, b: string | null | undefined): string {
  const left = a || '';
  const right = b || '';

  if (left && right && left >= right) {
    throw new Error(`Invalid fractional bounds: "${left}" >= "${right}"`);
  }

  // Pad to equal length + 1 to find midpoint cleanly
  const maxLen = Math.max(left.length, right.length) + 2;
  let result = '';

  for (let i = 0; i < maxLen; i++) {
    const lVal = i < left.length ? charToVal(left[i]) : 0;
    const rVal = i < right.length ? charToVal(right[i]) : (right ? 0 : BASE);

    if (lVal === rVal) {
      result += DIGITS[lVal];
      continue;
    }

    if (rVal - lVal > 1) {
      const mid = Math.floor((lVal + rVal) / 2);
      result += DIGITS[mid];
      return result;
    }

    // Adjacent digits: take left digit and continue into deeper precision
    result += DIGITS[lVal];
    // If right had no char at i (right === ''), we already set rVal = BASE so rVal - lVal > 1 unless lVal === BASE - 1
    // If we continue with right bounded above by next digit, clear right bound if right already ended?
    // Actually if left[i] < right[i] by 1, any suffix appended to left[0..i] is strictly < right!
    // So from here on, upper bound is BASE!
    const suffix = generateKeyBetween(left.slice(i + 1), null);
    return result + suffix;
  }

  return result + DIGITS[Math.floor(BASE / 2)];
}

export function generateNKeysBetween(a: string | null | undefined, b: string | null | undefined, n: number): string[] {
  const keys: string[] = [];
  let prev = a ?? null;
  for (let i = 0; i < n; i++) {
    const next = generateKeyBetween(prev, b);
    keys.push(next);
    prev = next;
  }
  return keys;
}
