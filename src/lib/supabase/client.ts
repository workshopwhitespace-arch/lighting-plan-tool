import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

let browserClient: SupabaseClient<Database> | null = null;

export function getSupabasePublishableKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getSupabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL;
}

export function isCloudConfigured(): boolean {
  const url = getSupabaseUrl();
  const publishableKey = getSupabasePublishableKey();
  return Boolean(
    url &&
      publishableKey &&
      url.trim().length > 0 &&
      publishableKey.trim().length > 0 &&
      !url.includes("your-project-ref"),
  );
}

export function getBrowserSupabase(): SupabaseClient<Database> | null {
  if (typeof window === "undefined") {
    return null;
  }

  if (!isCloudConfigured()) {
    return null;
  }

  if (!browserClient) {
    const url = getSupabaseUrl()!;
    const key = getSupabasePublishableKey()!;
    browserClient = createBrowserClient<Database>(url, key);
  }

  return browserClient;
}

export function createClient(): SupabaseClient<Database> {
  const client = getBrowserSupabase();
  if (!client) {
    throw new Error(
      "Supabase Cloud is not configured. Please set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }
  return client;
}
