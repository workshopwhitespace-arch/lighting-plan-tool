import {
  CLEANUP_DELETED_MODELS,
  extractWattagesFromText,
  formatWattages,
  loadFixtureLibrary as loadLocalLibrary,
  normalizeSeries,
  normalizeSymbolType,
  normalizeWattages,
  saveFixtureLibrary as saveLocalLibrary,
  STARTER_FIXTURE_IDS,
  toLegacyDatabaseSymbol,
  VALID_SYMBOLS,
  type FixtureLibraryEntry,
  type SymbolType,
} from "@/lib/fixtures/library";
import { getFixtureImage, saveFixtureImage } from "@/lib/fixtures/fixture-images";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";
import {
  uploadFixtureImageToCloud,
  getSignedFixtureImageUrl,
  downloadDrawingFromCloud,
} from "@/lib/supabase/storage";

export async function fetchCustomFixturesFromCloud(): Promise<FixtureLibraryEntry[] | null> {
  if (!isCloudConfigured()) {
    return null;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data, error } = await supabase
    .from("fixtures")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error || !data) {
    console.warn("Could not fetch cloud fixtures:", error);
    return null;
  }

  const entries: FixtureLibraryEntry[] = [];
  for (const item of data) {
    const extended = item as typeof item & {
      series?: string | null;
      wattages?: unknown;
      cct?: string | null;
    };

    let wattages: number[] = [];
    if (extended.wattages) {
      wattages = normalizeWattages(extended.wattages);
    } else if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
      try {
        const parsedCct = JSON.parse(extended.cct);
        if (Array.isArray(parsedCct.wattages)) {
          wattages = normalizeWattages(parsedCct.wattages);
        }
      } catch {
        // Ignore JSON parse error
      }
    }
    if (wattages.length === 0 && item.description) {
      wattages = extractWattagesFromText(item.description);
    }
    if (wattages.length === 0) {
      wattages = normalizeWattages(item.wattage ?? 10);
    }

    let imageUrl =
      item.image_url && !item.image_url.startsWith("blob:")
        ? item.image_url
        : undefined;

    if (imageUrl && !imageUrl.startsWith("http") && !imageUrl.startsWith("data:")) {
      try {
        const signed = await getSignedFixtureImageUrl(imageUrl);
        if (signed) {
          downloadDrawingFromCloud(imageUrl)
            .then(async (blob) => {
              if (blob) {
                await saveFixtureImage(item.id, blob, blob.type, item.model);
              }
            })
            .catch(() => {});
          imageUrl = signed;
        }
      } catch {
        // Fallback to storing path
      }
    }

    let canonicalSymbol: SymbolType = normalizeSymbolType(item.symbol);
    if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
      try {
        const parsedCct = JSON.parse(extended.cct);
        if (parsedCct.symbol && VALID_SYMBOLS.has(parsedCct.symbol)) {
          canonicalSymbol = normalizeSymbolType(parsedCct.symbol);
        }
      } catch {
        // Ignore JSON parse error
      }
    }

    entries.push({
      id: item.id,
      series: normalizeSeries(extended.series ?? item.family),
      family: item.family || normalizeSeries(extended.series ?? item.family),
      model: item.model,
      description: item.description || "",
      wattages: wattages.length > 0 ? wattages : [10],
      symbol: canonicalSymbol,
      imageUrl,
      isArchived: item.is_archived,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    });
  }

  return entries;
}

export async function syncFixtureToCloud(
  fixture: FixtureLibraryEntry,
): Promise<boolean> {
  if (!isCloudConfigured()) {
    return false;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return false;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return false;
  }

  // Upload image to Supabase Storage if an IndexedDB blob is available and image_url is not already a persistent storage path
  let finalImageUrl: string | null =
    fixture.imageUrl && !fixture.imageUrl.startsWith("blob:")
      ? fixture.imageUrl
      : null;

  try {
    const localBlob = await getFixtureImage(fixture.id);
    if (localBlob) {
      const uploadRes = await uploadFixtureImageToCloud(fixture.id, localBlob);
      if (uploadRes?.storagePath) {
        finalImageUrl = uploadRes.storagePath;
      }
    }
  } catch (err) {
    console.warn(`Could not upload fixture image for ${fixture.id} to cloud:`, err);
  }

  const wattages = normalizeWattages(fixture.wattages);
  const primaryWattage = wattages[0] ?? 0;
  const description =
    fixture.description || `${fixture.model} · ${formatWattages(wattages)}`;

  const cctPayload = JSON.stringify({
    wattages,
    series: fixture.series,
    symbol: fixture.symbol,
  });

  let { error } = await supabase.from("fixtures").upsert(
    {
      id: fixture.id,
      user_id: user.id,
      family: fixture.series || fixture.family,
      model: fixture.model,
      description,
      wattage: primaryWattage,
      finish: "",
      cct: cctPayload,
      color: "#F59E0B",
      symbol: fixture.symbol,
      image_url: finalImageUrl,
      automation_eligible: false,
      is_archived: fixture.isArchived,
      created_at: fixture.createdAt,
      updated_at: fixture.updatedAt || new Date().toISOString(),
    },
    { onConflict: "id" },
  );

  // If rejected by database symbol check constraint, retry with legacy database symbol
  if (
    error &&
    (error.code === "23514" ||
      error.message?.includes("symbol_check") ||
      error.message?.includes("check constraint"))
  ) {
    const legacySymbol = toLegacyDatabaseSymbol(fixture.symbol);
    const retryRes = await supabase.from("fixtures").upsert(
      {
        id: fixture.id,
        user_id: user.id,
        family: fixture.series || fixture.family,
        model: fixture.model,
        description,
        wattage: primaryWattage,
        finish: "",
        cct: cctPayload,
        color: "#F59E0B",
        symbol: legacySymbol as SymbolType,
        image_url: finalImageUrl,
        automation_eligible: false,
        is_archived: fixture.isArchived,
        created_at: fixture.createdAt,
        updated_at: fixture.updatedAt || new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    error = retryRes.error;
  }

  if (error) {
    console.warn("Failed to sync fixture to cloud:", error);
    return false;
  }

  return !error;
}

export async function deleteFixtureFromCloud(id: string): Promise<boolean> {
  if (!isCloudConfigured()) {
    return true;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return true;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return true;
  }

  const { error } = await supabase
    .from("fixtures")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    console.warn("Could not delete fixture from cloud:", error);
    return false;
  }

  return true;
}

export async function deleteFixtureModelFromCloud(modelName: string): Promise<boolean> {
  if (!isCloudConfigured()) {
    return true;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return true;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return true;
  }

  const { error } = await supabase
    .from("fixtures")
    .delete()
    .ilike("model", modelName)
    .eq("user_id", user.id);

  if (error) {
    console.warn("Could not delete fixture model from cloud:", error);
    return false;
  }

  return true;
}

export async function getFixtureLibrary(): Promise<{
  entries: FixtureLibraryEntry[];
  source: "cloud" | "local";
}> {
  if (isCloudConfigured()) {
    try {
      const customCloud = await fetchCustomFixturesFromCloud();
      if (customCloud !== null) {
        const cloudFiltered = customCloud.filter(
          (f) =>
            !STARTER_FIXTURE_IDS.has(f.id) &&
            !CLEANUP_DELETED_MODELS.has(f.model.trim().toLowerCase()),
        );
        saveLocalLibrary(cloudFiltered);
        return { entries: cloudFiltered, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud fixture fetch failed, falling back to local:", err);
    }
  }

  return { entries: loadLocalLibrary(), source: "local" };
}
