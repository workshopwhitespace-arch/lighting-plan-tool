/**
 * Editor-side fixture options.
 *
 * Body finish and CCT are no longer stored on the fixture library model; they
 * are chosen when placing/editing a fixture in the lighting plan editor.
 */

export const BODY_FINISH_OPTIONS = [
  "White",
  "Matte White",
  "Black",
  "Matte Black",
  "Grey",
  "Silver",
  "Brass",
  "Anodized Aluminium",
] as const;

export const CCT_OPTIONS = [
  "2700K",
  "3000K",
  "3500K",
  "4000K",
  "5000K",
  "6500K",
] as const;

export const DEFAULT_BODY_FINISH = "White";
export const DEFAULT_CCT = "3000K";

/** Adds a current value to an option list when it is not one of the presets. */
export function withCurrentOption(
  options: readonly string[],
  current: string,
): string[] {
  if (!current || options.includes(current)) {
    return [...options];
  }
  return [current, ...options];
}
