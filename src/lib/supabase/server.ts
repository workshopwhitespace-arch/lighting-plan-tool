import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "./types";
import { isCloudConfigured, getSupabaseUrl, getSupabasePublishableKey } from "./client";

/**
 * Creates a server Supabase client using Next.js request cookies.
 * Handles reading and writing cookies (e.g. session tokens) in server components and route handlers.
 */
export async function getServerSupabase(): Promise<SupabaseClient<Database> | null> {
  if (!isCloudConfigured()) {
    return null;
  }

  const cookieStore = await cookies();
  const url = getSupabaseUrl()!;
  const publishableKey = getSupabasePublishableKey()!;

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options as CookieOptions);
          });
        } catch {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if you have middleware refreshing user sessions.
        }
      },
    },
  });
}

/**
 * Creates an administrative Supabase client using the Service Role Key.
 * NEVER expose this to the browser or call from client components.
 */
export function getAdminSupabase(): SupabaseClient<Database> | null {
  const url = getSupabaseUrl();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey || !isCloudConfigured()) {
    return null;
  }

  return createSupabaseClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
