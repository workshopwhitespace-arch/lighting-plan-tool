/**
 * Wattage parsing, multiplier variant normalization, and calculations.
 *
 * Supported formats:
 * - Single normal values: "7W", "7 W", "12", "18W", "24W" -> 7, 12, 18, 24
 * - Multiplication values: "7x2W", "7 × 2W", "7 x 2 W", "7*2"
 *   -> Normalized format: "7 × 2W"
 *   -> Total rated calculation: 7 × 2 = 14 W
 *   -> Never 72W, never 7W, never 2W.
 */

export interface ParsedWattage {
  total: number;
  label: string; // e.g. "7 × 2W" or "7 W"
  unitWattage: number;
  multiplier: number;
  isMultiplication: boolean;
}

export function parseWattageInput(input: string | number): ParsedWattage | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    return {
      total: input,
      label: `${input} W`,
      unitWattage: input,
      multiplier: 1,
      isMultiplication: false,
    };
  }

  const clean = input.trim();
  if (!clean) return null;

  // Match multiplication like 7x2W, 7 × 2W, 7 x 2 W, 7*2W
  const multMatch = clean.match(/^(\d+(?:\.\d+)?)\s*(?:[xX*×])\s*(\d+(?:\.\d+)?)\s*W?$/i);
  if (multMatch) {
    const val1 = parseFloat(multMatch[1]);
    const val2 = parseFloat(multMatch[2]);
    if (!Number.isFinite(val1) || !Number.isFinite(val2) || val1 <= 0 || val2 <= 0) {
      return null;
    }
    const total = Math.round(val1 * val2 * 100) / 100;
    return {
      total,
      label: `${val1} × ${val2}W`,
      unitWattage: val1,
      multiplier: val2,
      isMultiplication: true,
    };
  }

  // Match single number like 7W, 12.5 W, 18
  const singleMatch = clean.match(/^(\d+(?:\.\d+)?)\s*W?$/i);
  if (singleMatch) {
    const val = parseFloat(singleMatch[1]);
    if (!Number.isFinite(val) || val <= 0) return null;
    return {
      total: val,
      label: `${val} W`,
      unitWattage: val,
      multiplier: 1,
      isMultiplication: false,
    };
  }

  return null;
}

/** Formats an array of wattages with optional custom labels */
export function formatWattagesWithLabels(
  wattages: readonly number[],
  labels?: Record<number, string>,
): string {
  if (!wattages || wattages.length === 0) return "";
  return wattages
    .map((w) => labels?.[w] ?? `${w} W`)
    .join(", ");
}

