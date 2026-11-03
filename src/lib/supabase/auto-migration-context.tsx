"use client";

import * as React from "react";
import { useAuth } from "./auth-context";
import {
  checkMigrationNeeded,
  inspectLocalData,
  migrateLocalDataToSupabase,
  formatSupabaseError,
  isMigrationRunningForUser,
  type LocalDataInventory,
  type MigrationProgress,
  type MigrationResult,
  type MigrationStage,
  type FailedItem,
} from "./migration";

export interface AutoMigrationContextType {
  status: MigrationStage;
  isChecking: boolean;
  isMigrating: boolean;
  inventory: LocalDataInventory | null;
  progress: MigrationProgress | null;
  result: MigrationResult | null;
  failedItems: FailedItem[];
  migratedItemCount: number;
  totalItemCount: number;
  errorMessage: string | null;
  checkStatus: () => Promise<void>;
  retryFailedItems: (retryIds?: string[]) => Promise<void>;
}

const AutoMigrationContext = React.createContext<AutoMigrationContextType>({
  status: "idle",
  isChecking: false,
  isMigrating: false,
  inventory: null,
  progress: null,
  result: null,
  failedItems: [],
  migratedItemCount: 0,
  totalItemCount: 0,
  errorMessage: null,
  checkStatus: async () => {},
  retryFailedItems: async () => {},
});

export function AutoMigrationProvider({ children }: { children: React.ReactNode }) {
  const { user, isCloudConfigured } = useAuth();

  const [status, setStatus] = React.useState<MigrationStage>("idle");
  const [isChecking, setIsChecking] = React.useState(false);
  const [isMigrating, setIsMigrating] = React.useState(false);
  const [inventory, setInventory] = React.useState<LocalDataInventory | null>(null);
  const [progress, setProgress] = React.useState<MigrationProgress | null>(null);
  const [result, setResult] = React.useState<MigrationResult | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  // Ref to track which user has already been checked/migrated in this session
  // This completely prevents repeated migration runs on client route changes or re-renders.
  const checkedUserIdRef = React.useRef<string | null>(null);
  const isExecutingRef = React.useRef(false);

  // Helper to run migration pipeline
  const executeMigration = React.useCallback(
    async (userId: string, retryIds?: string[]) => {
      if (isExecutingRef.current || isMigrationRunningForUser(userId)) {
        return;
      }

      isExecutingRef.current = true;
      setIsMigrating(true);
      setErrorMessage(null);

      try {
        const res = await migrateLocalDataToSupabase((p) => {
          setProgress(p);
          if (p.stage) {
            setStatus(p.stage);
          }
        }, retryIds);

        setResult(res);

        if (res.success && res.failedItems.length === 0) {
          setStatus("completed");
          if (typeof window !== "undefined") {
            try {
              window.localStorage.setItem(
                `lumen.migration.completed.${userId}`,
                new Date().toISOString(),
              );
            } catch {
              // Ignore localStorage quota errors
            }
          }
        } else {
          setStatus("completed-with-failures");
        }

        // Re-scan inventory to reflect updated counts
        const updatedInventory = await inspectLocalData();
        setInventory(updatedInventory);
      } catch (err) {
        const formatted = formatSupabaseError("automatic migration pipeline", err);
        setErrorMessage(formatted.error);
        setStatus("completed-with-failures");
        setResult({
          success: false,
          migratedCounts: { projects: 0, floors: 0, fixtures: 0, drawings: 0, library: 0 },
          skippedExistingCounts: { projects: 0, drawings: 0, library: 0 },
          failedItems: [
            {
              id: "system",
              type: "project",
              name: "Migration Execution",
              ...formatted,
            },
          ],
          verified: false,
        });
      } finally {
        isExecutingRef.current = false;
        setIsMigrating(false);
      }
    },
    [],
  );

  // Check inventory and trigger automatic migration if needed
  const checkAndTriggerMigration = React.useCallback(
    async (currentUser: { id: string }, force = false) => {
      if (!isCloudConfigured || isExecutingRef.current) {
        return;
      }

      setIsChecking(true);
      setStatus("checking");
      setErrorMessage(null);

      try {
        const check = await checkMigrationNeeded(currentUser);
        setInventory(check.inventory);

        if (check.needed || force) {
          setStatus("pending");
          await executeMigration(currentUser.id);
        } else {
          // If no migration needed, check if user completed it previously
          let previouslyCompleted = false;
          if (typeof window !== "undefined") {
            previouslyCompleted = Boolean(
              window.localStorage.getItem(`lumen.migration.completed.${currentUser.id}`),
            );
          }
          setStatus(previouslyCompleted ? "completed" : "idle");
        }
      } catch (err) {
        console.warn("Auto-migration check failed:", err);
        setStatus("idle");
      } finally {
        setIsChecking(false);
      }
    },
    [isCloudConfigured, executeMigration],
  );

  // Automatically trigger migration when an authenticated user is available
  React.useEffect(() => {
    let isCancelled = false;

    if (!isCloudConfigured || !user) {
      checkedUserIdRef.current = null;
      queueMicrotask(() => {
        if (!isCancelled) {
          setStatus("idle");
          setResult(null);
          setProgress(null);
          setErrorMessage(null);
        }
      });
      inspectLocalData().then((data) => {
        if (!isCancelled) setInventory(data);
      }).catch(() => {});
      return () => {
        isCancelled = true;
      };
    }

    // Only run automatically once per user session, not on route changes
    if (checkedUserIdRef.current === user.id) {
      return () => {
        isCancelled = true;
      };
    }

    checkedUserIdRef.current = user.id;
    void checkAndTriggerMigration(user);

    return () => {
      isCancelled = true;
    };
  }, [user, isCloudConfigured, checkAndTriggerMigration]);

  // Explicit check trigger (e.g. from UI "Scan Storage" or refresh)
  const checkStatus = React.useCallback(async () => {
    if (user) {
      await checkAndTriggerMigration(user, false);
    } else {
      const inv = await inspectLocalData();
      setInventory(inv);
    }
  }, [user, checkAndTriggerMigration]);

  // Retry failed items
  const retryFailedItems = React.useCallback(
    async (retryIds?: string[]) => {
      if (!user) return;
      const ids = retryIds ?? (result?.failedItems.map((f) => f.id) || []);
      await executeMigration(user.id, ids.length > 0 ? ids : undefined);
    },
    [user, result, executeMigration],
  );

  const failedItems = React.useMemo(() => result?.failedItems ?? [], [result]);

  const migratedItemCount = React.useMemo(() => {
    if (progress?.current) return progress.current;
    if (result) {
      return (
        result.migratedCounts.projects +
        result.migratedCounts.floors +
        result.migratedCounts.fixtures +
        result.migratedCounts.drawings +
        result.migratedCounts.library
      );
    }
    return 0;
  }, [progress, result]);

  const totalItemCount = React.useMemo(() => {
    if (progress?.total) return progress.total;
    if (inventory) {
      return (
        inventory.projectCount +
        inventory.floorCount +
        inventory.fixtureCount +
        inventory.drawingCount +
        inventory.customVariantCount +
        1
      );
    }
    return 0;
  }, [progress, inventory]);

  const value = React.useMemo(
    () => ({
      status,
      isChecking,
      isMigrating,
      inventory,
      progress,
      result,
      failedItems,
      migratedItemCount,
      totalItemCount,
      errorMessage,
      checkStatus,
      retryFailedItems,
    }),
    [
      status,
      isChecking,
      isMigrating,
      inventory,
      progress,
      result,
      failedItems,
      migratedItemCount,
      totalItemCount,
      errorMessage,
      checkStatus,
      retryFailedItems,
    ],
  );

  return (
    <AutoMigrationContext.Provider value={value}>
      {children}
    </AutoMigrationContext.Provider>
  );
}

export function useAutoMigration(): AutoMigrationContextType {
  const context = React.useContext(AutoMigrationContext);
  if (!context) {
    throw new Error("useAutoMigration must be used within an AutoMigrationProvider");
  }
  return context;
}

