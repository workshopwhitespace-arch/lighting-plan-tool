"use client";

import * as React from "react";
import type { User, Session } from "@supabase/supabase-js";
import { getBrowserSupabase, isCloudConfigured } from "./client";

export interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isCloudConfigured: boolean;
  signInWithPassword: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUpWithPassword: (
    email: string,
    password: string,
    fullName?: string,
  ) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextType>({
  user: null,
  session: null,
  isLoading: false,
  isCloudConfigured: false,
  signInWithPassword: async () => ({ error: new Error("Auth not configured") }),
  signUpWithPassword: async () => ({ error: new Error("Auth not configured") }),
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [session, setSession] = React.useState<Session | null>(null);
  const [isLoading] = React.useState(false);
  const cloudAvailable = React.useMemo(() => isCloudConfigured(), []);

  React.useEffect(() => {
    if (!cloudAvailable) {
      return;
    }

    const supabase = getBrowserSupabase();
    if (!supabase) {
      return;
    }

    // Get initial session
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      setSession(initialSession);
      setUser(initialSession?.user ?? null);
    });

    // Listen for auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [cloudAvailable]);

  const signInWithPassword = React.useCallback(
    async (email: string, password: string) => {
      const supabase = getBrowserSupabase();
      if (!supabase) {
        return { error: new Error("Supabase is not configured in this environment.") };
      }
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      return { error: error ? new Error(error.message) : null };
    },
    [],
  );

  const signUpWithPassword = React.useCallback(
    async (email: string, password: string, fullName?: string) => {
      const supabase = getBrowserSupabase();
      if (!supabase) {
        return { error: new Error("Supabase is not configured in this environment.") };
      }
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName || "",
          },
        },
      });
      return { error: error ? new Error(error.message) : null };
    },
    [],
  );

  const signOut = React.useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        isCloudConfigured: cloudAvailable,
        signInWithPassword,
        signUpWithPassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return React.useContext(AuthContext);
}
