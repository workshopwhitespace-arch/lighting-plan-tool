import {
  CLEANUP_DELETED_MODELS,
  extractWattagesFromText,
  formatWattages,
  inferModelSymbol,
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
import {
  getFixtureImage,
  saveFixtureImage,
  listFixtureImages,
  importFixtureImagesPackage,
  type FixtureImagesPackage,
} from "@/lib/fixtures/fixture-images";
import { refreshFixtureImages } from "@/hooks/use-fixture-images";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";
import {
  uploadFixtureImageToCloud,
  getSignedFixtureImageUrl,
  downloadDrawingFromCloud,
  normalizeFixtureStoragePath,
} from "@/lib/supabase/storage";

export interface FixtureImageAuditReport {
  totalAudited: number;
  validCloud: number;
  localOnlyUploaded: number;
  missingImages: number;
  repairedStoragePaths: number;
  errors: Array<{ id: string; model: string; error: string }>;
}

export function convertCloudFixtureRow(
  rawItem: unknown,
): FixtureLibraryEntry | null {
  if (!rawItem || typeof rawItem !== "object") return null;
  const item = rawItem as Record<string, unknown>;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const model =
    typeof item.model === "string"
      ? item.model.trim()
      : typeof item.name === "string"
        ? item.name.trim()
        : "";
  if (!id || !model) return null;

  const extended = item as Record<string, unknown> & {
    series?: string | null;
    wattages?: unknown;
    cct?: string | null;
  };

  let wattages: number[] = [];
  let hasExplicitWattages = false;
  if (Array.isArray(extended.wattages)) {
    wattages = normalizeWattages(extended.wattages);
    hasExplicitWattages = true;
  } else if (extended.wattages) {
    wattages = normalizeWattages(extended.wattages);
    hasExplicitWattages = true;
  } else if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
    try {
      const parsedCct = JSON.parse(extended.cct);
      if (Array.isArray(parsedCct.wattages)) {
        wattages = normalizeWattages(parsedCct.wattages);
        hasExplicitWattages = true;
      }
    } catch {
      // Ignore JSON parse error
    }
  }
  if (!hasExplicitWattages) {
    if (typeof item.description === "string") {
      const extracted = extractWattagesFromText(item.description);
      if (extracted.length > 0) {
        wattages = extracted;
      }
    }
    if (wattages.length === 0 && item.wattage !== undefined && item.wattage !== null && Number(item.wattage) > 0) {
      wattages = normalizeWattages(item.wattage);
    }
  }

  let canonicalSymbol: SymbolType = normalizeSymbolType(item.symbol as string);
  let wattageLabels: Record<number, string> | undefined = undefined;
  if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
    try {
      const parsedCct = JSON.parse(extended.cct);
      if (parsedCct.symbol && VALID_SYMBOLS.has(parsedCct.symbol)) {
        canonicalSymbol = normalizeSymbolType(parsedCct.symbol);
      }
      if (parsedCct.wattageLabels && typeof parsedCct.wattageLabels === "object") {
        wattageLabels = parsedCct.wattageLabels as Record<number, string>;
      }
    } catch {
      // Ignore JSON parse error
    }
  }

  canonicalSymbol = inferModelSymbol(model, canonicalSymbol);
  const cleanStoragePath = normalizeFixtureStoragePath(item.image_url as string | null);
  const imageUrl =
    cleanStoragePath ||
    (typeof item.image_url === "string" &&
    !item.image_url.startsWith("blob:") &&
    (item.image_url.startsWith("data:") || item.image_url.startsWith("http"))
      ? item.image_url
      : undefined);

  return {
    id,
    series: normalizeSeries(extended.series ?? item.family),
    family:
      typeof item.family === "string" && item.family.trim()
        ? item.family.trim()
        : normalizeSeries(extended.series ?? item.family),
    model,
    description: typeof item.description === "string" ? item.description : "",
    wattages,
    wattageLabels,
    symbol: canonicalSymbol,
    imageUrl: imageUrl || undefined,
    isArchived: Boolean(item.is_archived),
    createdAt: typeof item.created_at === "string" ? item.created_at : new Date().toISOString(),
    updatedAt: typeof item.updated_at === "string" ? item.updated_at : new Date().toISOString(),
  };
}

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
    let hasExplicitWattages = false;
    if (Array.isArray(extended.wattages)) {
      wattages = normalizeWattages(extended.wattages);
      hasExplicitWattages = true;
    } else if (extended.wattages) {
      wattages = normalizeWattages(extended.wattages);
      hasExplicitWattages = true;
    } else if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
      try {
        const parsedCct = JSON.parse(extended.cct);
        if (Array.isArray(parsedCct.wattages)) {
          wattages = normalizeWattages(parsedCct.wattages);
          hasExplicitWattages = true;
        }
      } catch {
        // Ignore JSON parse error
      }
    }
    if (!hasExplicitWattages) {
      if (item.description) {
        const extracted = extractWattagesFromText(item.description);
        if (extracted.length > 0) {
          wattages = extracted;
        }
      }
      if (wattages.length === 0 && item.wattage !== undefined && item.wattage !== null && Number(item.wattage) > 0) {
        wattages = normalizeWattages(item.wattage);
      }
    }

    let imageUrl: string | undefined = undefined;
    const cleanStoragePath = normalizeFixtureStoragePath(item.image_url);

    if (cleanStoragePath) {
      // If the database stored a temporary signed URL or bucket-prefixed URL,
      // update the record in the background with the permanent storage path.
      if (item.image_url !== cleanStoragePath) {
        void supabase
          .from("fixtures")
          .update({ image_url: cleanStoragePath })
          .eq("id", item.id);
      }

      // Check whether local IndexedDB already has this fixture image
      try {
        const localBlob = await getFixtureImage(item.id);
        if (!localBlob) {
          // PC B / new device: fetch a fresh signed URL for instant display
          const signed = await getSignedFixtureImageUrl(cleanStoragePath);
          if (signed) {
            imageUrl = signed;
          }
          // Asynchronously download and cache the blob into IndexedDB
          void downloadDrawingFromCloud(cleanStoragePath)
            .then(async (blob) => {
              if (blob) {
                await saveFixtureImage(item.id, blob, blob.type, item.model);
                await refreshFixtureImages();
              }
            })
            .catch((err) => {
              console.warn(`Could not cache cloud image for ${item.model}:`, err);
            });
        } else {
          // Local blob is already cached; we can keep cleanStoragePath or generate signed
          imageUrl = cleanStoragePath;
        }
      } catch {
        imageUrl = cleanStoragePath;
      }
    } else if (
      item.image_url &&
      !item.image_url.startsWith("blob:") &&
      (item.image_url.startsWith("data:") || item.image_url.startsWith("http"))
    ) {
      imageUrl = item.image_url;
    } else {
      // Cloud database has no image_url: check if local IndexedDB has a blob (PC A)
      try {
        const localBlob =
          (await getFixtureImage(item.id)) ||
          (item.model ? await getFixtureImage(item.model) : null);
        if (localBlob) {
          // Upload to Supabase Storage and repair the database record in background
          void uploadFixtureImageToCloud(item.id, localBlob).then(async (uploadRes) => {
            if (uploadRes?.storagePath) {
              await supabase
                .from("fixtures")
                .update({ image_url: uploadRes.storagePath })
                .eq("id", item.id);
            }
          });
        }
      } catch {
        // Ignore background upload errors
      }
    }

    let canonicalSymbol: SymbolType = normalizeSymbolType(item.symbol);
    let wattageLabels: Record<number, string> | undefined = undefined;
    if (typeof extended.cct === "string" && extended.cct.startsWith("{")) {
      try {
        const parsedCct = JSON.parse(extended.cct);
        if (parsedCct.symbol && VALID_SYMBOLS.has(parsedCct.symbol)) {
          canonicalSymbol = normalizeSymbolType(parsedCct.symbol);
        }
        if (parsedCct.wattageLabels && typeof parsedCct.wattageLabels === "object") {
          wattageLabels = parsedCct.wattageLabels;
        }
      } catch {
        // Ignore JSON parse error
      }
    }

    canonicalSymbol = inferModelSymbol(item.model, canonicalSymbol);

    entries.push({
      id: item.id,
      series: normalizeSeries(extended.series ?? item.family),
      family: item.family || normalizeSeries(extended.series ?? item.family),
      model: item.model,
      description: item.description || "",
      wattages,
      wattageLabels,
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

  // Upload image to Supabase Storage if an IndexedDB blob is available
  let finalImageUrl: string | null = null;

  try {
    const localBlob =
      (await getFixtureImage(fixture.id)) ||
      (fixture.model ? await getFixtureImage(fixture.model) : null);

    if (localBlob) {
      const uploadRes = await uploadFixtureImageToCloud(fixture.id, localBlob);
      if (uploadRes?.storagePath) {
        finalImageUrl = uploadRes.storagePath;
      }
    } else if (fixture.imageUrl) {
      finalImageUrl = normalizeFixtureStoragePath(fixture.imageUrl) || fixture.imageUrl;
    }
  } catch (err) {
    console.warn(`Could not upload fixture image for ${fixture.id} to cloud:`, err);
    if (fixture.imageUrl) {
      finalImageUrl = normalizeFixtureStoragePath(fixture.imageUrl) || fixture.imageUrl;
    }
  }

  const wattages = normalizeWattages(fixture.wattages);
  const primaryWattage: number | null = wattages.length > 0 ? wattages[0] : null;
  const description =
    fixture.description ||
    (wattages.length > 0
      ? `${fixture.model} · ${formatWattages(wattages, fixture.wattageLabels)}`
      : `${fixture.model} · ${fixture.series}`);

  const cctPayload = JSON.stringify({
    wattages,
    wattageLabels: fixture.wattageLabels,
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

  const isSymbolError = (err: { code?: string; message?: string } | null | undefined) =>
    Boolean(
      err &&
        (err.code === "23514" ||
          err.message?.includes("symbol_check") ||
          err.message?.includes("check constraint")),
    );

  const isWattageNullError = (err: { code?: string; message?: string } | null | undefined) =>
    Boolean(
      err &&
        (err.code === "23502" ||
          err.message?.includes("not-null") ||
          err.message?.includes("null value in column \"wattage\"")),
    );

  // If rejected by database NOT NULL constraint on wattage column or symbol check constraint,
  // apply compatible fallbacks while preserving authoritative symbol and wattages in cctPayload
  if (isSymbolError(error) || isWattageNullError(error)) {
    const symbolToUse = isSymbolError(error)
      ? (toLegacyDatabaseSymbol(fixture.symbol) as SymbolType)
      : fixture.symbol;
    const wattageToUse = isWattageNullError(error) ? 0 : primaryWattage;

    const retryRes = await supabase.from("fixtures").upsert(
      {
        id: fixture.id,
        user_id: user.id,
        family: fixture.series || fixture.family,
        model: fixture.model,
        description,
        wattage: wattageToUse,
        finish: "",
        cct: cctPayload,
        color: "#F59E0B",
        symbol: symbolToUse,
        image_url: finalImageUrl,
        automation_eligible: false,
        is_archived: fixture.isArchived,
        created_at: fixture.createdAt,
        updated_at: fixture.updatedAt || new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (retryRes.error && (isSymbolError(retryRes.error) || isWattageNullError(retryRes.error))) {
      const retryBothRes = await supabase.from("fixtures").upsert(
        {
          id: fixture.id,
          user_id: user.id,
          family: fixture.series || fixture.family,
          model: fixture.model,
          description,
          wattage: 0,
          finish: "",
          cct: cctPayload,
          color: "#F59E0B",
          symbol: toLegacyDatabaseSymbol(fixture.symbol) as SymbolType,
          image_url: finalImageUrl,
          automation_eligible: false,
          is_archived: fixture.isArchived,
          created_at: fixture.createdAt,
          updated_at: fixture.updatedAt || new Date().toISOString(),
        },
        { onConflict: "id" },
      );
      error = retryBothRes.error;
    } else {
      error = retryRes.error;
    }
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

/**
 * Comprehensive cross-device audit and repair engine for fixture library images.
 * Idempotently reconciles:
 * 1. PC A local-only images (IndexedDB -> Supabase Storage upload -> DB update).
 * 2. Unclean database image paths (expired signed URLs / bucket prefixes -> clean storage path).
 * 3. PC B missing images (Supabase Storage -> download -> cache into IndexedDB).
 * 4. Refreshes application-wide reactive image cache upon completion.
 */
export async function repairAndSyncAllFixtureImages(): Promise<FixtureImageAuditReport> {
  const report: FixtureImageAuditReport = {
    totalAudited: 0,
    validCloud: 0,
    localOnlyUploaded: 0,
    missingImages: 0,
    repairedStoragePaths: 0,
    errors: [],
  };

  if (!isCloudConfigured()) {
    return report;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return report;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return report;
  }

  const { data: fixtures, error } = await supabase
    .from("fixtures")
    .select("id, model, image_url")
    .eq("user_id", user.id);

  if (error || !fixtures) {
    return report;
  }

  report.totalAudited = fixtures.length;

  for (const f of fixtures) {
    try {
      const cleanPath = normalizeFixtureStoragePath(f.image_url);

      // Check IndexedDB
      const localBlob =
        (await getFixtureImage(f.id)) ||
        (f.model ? await getFixtureImage(f.model) : null);

      if (cleanPath) {
        report.validCloud++;

        // 1. Repair DB path if it held an expired signed URL or dirty prefix
        if (f.image_url !== cleanPath) {
          const { error: updateErr } = await supabase
            .from("fixtures")
            .update({ image_url: cleanPath })
            .eq("id", f.id);
          if (!updateErr) {
            report.repairedStoragePaths++;
          }
        }

        // 2. If local device is missing the blob, download and cache it locally
        if (!localBlob) {
          try {
            const blob = await downloadDrawingFromCloud(cleanPath);
            if (blob) {
              await saveFixtureImage(f.id, blob, blob.type, f.model);
            }
          } catch (downloadErr) {
            console.warn(`Could not cache cloud image for ${f.model}:`, downloadErr);
          }
        }
      } else if (localBlob) {
        // 3. Image exists only locally in IndexedDB: upload to Supabase Storage
        const uploadRes = await uploadFixtureImageToCloud(f.id, localBlob);
        if (uploadRes?.storagePath) {
          await supabase
            .from("fixtures")
            .update({ image_url: uploadRes.storagePath })
            .eq("id", f.id);
          report.localOnlyUploaded++;
          report.validCloud++;
        }
      } else {
        // 4. Truly missing image (never uploaded locally or in cloud)
        report.missingImages++;
      }
    } catch (err) {
      report.errors.push({
        id: f.id,
        model: f.model,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Notify UI of updated image cache
  await refreshFixtureImages();

  return report;
}

export interface LocalCloudSyncReport {
  totalScannedLocal: number;
  uploadedCount: number;
  updatedDbRows: number;
  alreadyInCloud: number;
  errors: Array<{ id: string; model?: string; error: string }>;
}

/**
 * Pushes every single local fixture image in IndexedDB to Supabase Storage,
 * and updates corresponding fixtures table rows with permanent storage paths.
 * Can be run directly on PC A or on PC B after importing an image backup package.
 */
export async function syncAllLocalImagesToCloud(): Promise<LocalCloudSyncReport> {
  const report: LocalCloudSyncReport = {
    totalScannedLocal: 0,
    uploadedCount: 0,
    updatedDbRows: 0,
    alreadyInCloud: 0,
    errors: [],
  };

  if (!isCloudConfigured()) {
    report.errors.push({ id: "all", error: "Supabase Cloud is not configured." });
    return report;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    report.errors.push({ id: "all", error: "Supabase client unavailable." });
    return report;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    report.errors.push({
      id: "all",
      error: "You must be signed in to synchronize images to Supabase.",
    });
    return report;
  }

  const localImages = await listFixtureImages();
  report.totalScannedLocal = localImages.length;

  if (localImages.length === 0) {
    return report;
  }

  // Fetch all cloud fixtures for this user
  const { data: cloudFixtures, error: fixErr } = await supabase
    .from("fixtures")
    .select("id, model, image_url")
    .eq("user_id", user.id);

  if (fixErr) {
    report.errors.push({
      id: "all",
      error: `Failed to query cloud fixtures: ${fixErr.message}`,
    });
    return report;
  }

  const fixturesList = cloudFixtures || [];
  const fixtureById = new Map<string, (typeof fixturesList)[0]>();
  const fixturesByModel = new Map<string, Array<(typeof fixturesList)[0]>>();

  for (const f of fixturesList) {
    fixtureById.set(f.id, f);
    if (f.model) {
      const key = f.model.trim().toLowerCase();
      const existing = fixturesByModel.get(key) || [];
      existing.push(f);
      fixturesByModel.set(key, existing);
    }
  }

  for (const record of localImages) {
    if (!record.blob || record.blob.size === 0) continue;
    try {
      // 1. Upload to Supabase Storage under user-scoped path
      const uploadRes = await uploadFixtureImageToCloud(record.fixtureId, record.blob);
      if (!uploadRes?.storagePath) {
        throw new Error("Upload did not return storage path");
      }
      report.uploadedCount++;
      const storagePath = uploadRes.storagePath;

      // 2. Identify all database fixtures that should receive this image
      const targetIds = new Set<string>();
      if (fixtureById.has(record.fixtureId)) {
        targetIds.add(record.fixtureId);
      }
      if (record.model) {
        const matching = fixturesByModel.get(record.model.trim().toLowerCase()) || [];
        for (const m of matching) {
          targetIds.add(m.id);
        }
      }

      // 3. Update database rows with permanent relative path
      for (const id of targetIds) {
        const { error: updateErr } = await supabase
          .from("fixtures")
          .update({ image_url: storagePath })
          .eq("id", id)
          .eq("user_id", user.id);

        if (!updateErr) {
          report.updatedDbRows++;
        }
      }
    } catch (err) {
      report.errors.push({
        id: record.fixtureId,
        model: record.model,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await refreshFixtureImages();
  return report;
}

/**
 * High-level recovery: imports an exported package from PC A into local IndexedDB
 * and immediately synchronizes all restored images to Supabase Cloud.
 */
export async function importAndUploadImagesPackage(
  bundleOrJson: string | FixtureImagesPackage,
): Promise<{
  importedCount: number;
  syncReport: LocalCloudSyncReport;
  errors: string[];
}> {
  const importRes = await importFixtureImagesPackage(bundleOrJson);
  const syncReport = await syncAllLocalImagesToCloud();
  return {
    importedCount: importRes.importedCount,
    syncReport,
    errors: importRes.errors.concat(
      syncReport.errors.map((e) => `${e.model || e.id}: ${e.error}`),
    ),
  };
}
