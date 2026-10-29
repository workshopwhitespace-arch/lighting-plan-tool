import {
  DEFAULT_LIBRARY_FIXTURES,
  loadFixtureLibrary as loadLocalLibrary,
  saveFixtureLibrary as saveLocalLibrary,
  type FixtureLibraryEntry,
} from "@/lib/fixtures/library";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";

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

  return data.map((item) => ({
    id: item.id,
    family: item.family,
    model: item.model,
    description: item.description || "",
    wattage: Number(item.wattage),
    finish: item.finish || "",
    cct: item.cct || "",
    color: item.color || "#F59E0B",
    symbol: item.symbol,
    imageUrl: item.image_url || undefined,
    automationEligible: item.automation_eligible,
    isArchived: item.is_archived,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  }));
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

  const { error } = await supabase.from("fixtures").upsert(
    {
      id: fixture.id,
      user_id: user.id,
      family: fixture.family,
      model: fixture.model,
      description: fixture.description || "",
      wattage: fixture.wattage,
      finish: fixture.finish || "",
      cct: fixture.cct || "",
      color: fixture.color || "#F59E0B",
      symbol: fixture.symbol,
      image_url: fixture.imageUrl || null,
      automation_eligible: fixture.automationEligible,
      is_archived: fixture.isArchived,
      created_at: fixture.createdAt,
      updated_at: fixture.updatedAt,
    },
    { onConflict: "id" },
  );

  return !error;
}

export async function getFixtureLibrary(): Promise<{
  entries: FixtureLibraryEntry[];
  source: "cloud" | "local";
}> {
  if (isCloudConfigured()) {
    try {
      const customCloud = await fetchCustomFixturesFromCloud();
      if (customCloud !== null) {
        // Merge defaults and custom fixtures
        const combined = [...customCloud, ...DEFAULT_LIBRARY_FIXTURES];
        saveLocalLibrary(combined);
        return { entries: combined, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud fixture fetch failed, falling back to local:", err);
    }
  }

  return { entries: loadLocalLibrary(), source: "local" };
}
