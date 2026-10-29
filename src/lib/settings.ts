export interface Settings {
  workspaceName: string;
  units: "metric" | "imperial";
  defaultVoltage: "120V" | "230V" | "24V";
  luxTarget: string;
  paperSize: "A3" | "A1" | "Letter";
  orientation: "landscape" | "portrait";
  planScale: string;
}

export const DEFAULT_SETTINGS: Settings = {
  workspaceName: "My workspace",
  units: "metric",
  defaultVoltage: "230V",
  luxTarget: "300",
  paperSize: "A3",
  orientation: "landscape",
  planScale: "1:100",
};

const STORAGE_KEY = "lumen.plan.settings.v1";

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickString(value: unknown, fallback: string, maxLength = 120): string {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, maxLength)
    : fallback;
}

/** Merges unknown raw data with defaults, producing a valid Settings object. */
export function normalizeSettings(raw: unknown): Settings {
  const record =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>)
      : {};

  return {
    workspaceName: pickString(record.workspaceName, DEFAULT_SETTINGS.workspaceName, 60),
    units: pick(record.units, ["metric", "imperial"] as const, DEFAULT_SETTINGS.units),
    defaultVoltage: pick(
      record.defaultVoltage,
      ["120V", "230V", "24V"] as const,
      DEFAULT_SETTINGS.defaultVoltage,
    ),
    luxTarget: pickString(record.luxTarget, DEFAULT_SETTINGS.luxTarget, 8),
    paperSize: pick(record.paperSize, ["A3", "A1", "Letter"] as const, DEFAULT_SETTINGS.paperSize),
    orientation: pick(
      record.orientation,
      ["landscape", "portrait"] as const,
      DEFAULT_SETTINGS.orientation,
    ),
    planScale: pickString(record.planScale, DEFAULT_SETTINGS.planScale, 12),
  };
}

/** Reads settings from local storage. Safe to call on the server. */
export function loadSettings(): Settings {
  if (typeof window === "undefined") {
    return DEFAULT_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_SETTINGS;
    }
    return normalizeSettings(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Persists settings to local storage. Fails silently when unavailable. */
export function saveSettings(settings: Settings): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota / availability errors
  }
}
