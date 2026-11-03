"use client";

import * as React from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/supabase/auth-context";
import {
  inspectLocalData,
  migrateLocalDataToSupabase,
  clearLocalDataAfterMigration,
  formatSupabaseError,
  type LocalDataInventory,
  type MigrationProgress,
  type MigrationResult,
} from "@/lib/supabase/migration";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CloudIcon,
  CloudUploadIcon,
  DatabaseIcon,
  FolderSyncIcon,
  Loader2Icon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";

export function CloudMigrationCard() {
  const { user, isCloudConfigured } = useAuth();
  const [inventory, setInventory] = React.useState<LocalDataInventory | null>(null);
  const [isLoadingInventory, setIsLoadingInventory] = React.useState(true);
  const [isMigrating, setIsMigrating] = React.useState(false);
  const [progress, setProgress] = React.useState<MigrationProgress | null>(null);
  const [result, setResult] = React.useState<MigrationResult | null>(null);
  const [showClearConfirm, setShowClearConfirm] = React.useState(false);
  const [localCleared, setLocalCleared] = React.useState(false);

  const scanInventory = React.useCallback(async () => {
    setIsLoadingInventory(true);
    try {
      const data = await inspectLocalData();
      setInventory(data);
    } finally {
      setIsLoadingInventory(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    inspectLocalData()
      .then((data) => {
        if (active) setInventory(data);
      })
      .finally(() => {
        if (active) setIsLoadingInventory(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleStartMigration = async (retryIds?: string[]) => {
    setIsMigrating(true);
    setResult(null);
    try {
      const res = await migrateLocalDataToSupabase((p) => {
        setProgress(p);
      }, retryIds);
      setResult(res);
      await scanInventory();
    } catch (err) {
      const formatted = formatSupabaseError("migration pipeline", err);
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
      setIsMigrating(false);
    }
  };

  const handleClearLocalData = async () => {
    await clearLocalDataAfterMigration();
    setLocalCleared(true);
    setShowClearConfirm(false);
    await scanInventory();
  };

  return (
    <Card className="ring-border">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-amber-500/10 p-2 text-amber-600">
              <CloudUploadIcon className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Cloud Synchronization & Migration
              </CardTitle>
              <CardDescription className="text-xs">
                Safely transfer projects, fixture configurations, and architectural drawings from this browser into Supabase PostgreSQL and private Cloud Storage.
              </CardDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={scanInventory}
            disabled={isLoadingInventory || isMigrating}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCwIcon className={`size-3.5 ${isLoadingInventory ? "animate-spin" : ""}`} />
            Scan Storage
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {/* Status bar */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Local Projects</span>
            <div className="mt-1 text-lg font-bold text-foreground">
              {inventory?.projectCount ?? 0}
            </div>
            <span className="text-[10px] text-muted-foreground">
              {inventory?.floorCount ?? 0} floors total
            </span>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Placed Fixtures</span>
            <div className="mt-1 text-lg font-bold text-foreground">
              {inventory?.fixtureCount ?? 0}
            </div>
            <span className="text-[10px] text-muted-foreground">With coordinates</span>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Stored Drawings</span>
            <div className="mt-1 text-lg font-bold text-foreground">
              {inventory?.drawingCount ?? 0}
            </div>
            <span className="text-[10px] text-muted-foreground">
              {inventory ? `${(inventory.totalDrawingBytes / (1024 * 1024)).toFixed(1)} MB` : "0 MB"}
            </span>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <span className="text-[11px] text-muted-foreground">Custom Fixtures</span>
            <div className="mt-1 text-lg font-bold text-foreground">
              {inventory?.customVariantCount ?? 0}
            </div>
            <span className="text-[10px] text-muted-foreground">Library variants</span>
          </div>
        </div>

        {/* Cloud Connection Warnings */}
        {!isCloudConfigured ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-semibold">
              <DatabaseIcon className="size-4" />
              <span>Offline / Local Mode</span>
            </div>
            <p className="mt-1 text-[11px] text-amber-800">
              Supabase environment variables (<code className="rounded bg-amber-200/60 px-1">NEXT_PUBLIC_SUPABASE_URL</code>) are not configured. The app is storing plans safely in this browser. Configure your Supabase project in <code className="rounded bg-amber-200/60 px-1">.env.local</code> to activate cloud features.
            </p>
          </div>
        ) : !user ? (
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 p-3 text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <CloudIcon className="size-4 text-amber-600" />
              <span>Supabase Cloud is configured. Sign in to sync your local data.</span>
            </div>
          </div>
        ) : null}

        {/* Progress bar during migration */}
        {isMigrating && progress && (
          <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 text-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-950">
              <span className="flex items-center gap-2">
                <Loader2Icon className="size-4 animate-spin text-amber-600" />
                Migrating: {progress.currentName}
              </span>
              <span>{progress.percent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-amber-200/60">
              <div
                className="h-full bg-amber-500 transition-all duration-300"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <span className="text-[11px] text-muted-foreground">
              Step {progress.current} of {progress.total}
            </span>
          </div>
        )}

        {/* Migration result alert */}
        {result && (
          <div
            className={`flex flex-col gap-2 rounded-lg border p-3.5 text-xs ${
              result.success
                ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {result.success ? (
                <>
                  <CheckCircle2Icon className="size-4 text-emerald-600" />
                  <span>Migration & Verification Successful!</span>
                </>
              ) : (
                <>
                  <AlertCircleIcon className="size-4 text-destructive" />
                  <span>Migration completed with {result.failedItems.length} failure(s)</span>
                </>
              )}
            </div>

            <div className="text-[11px] opacity-90">
              Migrated {result.migratedCounts.projects} project(s), {result.migratedCounts.floors} floor(s), {result.migratedCounts.fixtures} fixture(s), {result.migratedCounts.drawings} drawing file(s), and {result.migratedCounts.library} custom library item(s).
              {(result.skippedExistingCounts?.projects > 0 || result.skippedExistingCounts?.drawings > 0 || result.skippedExistingCounts?.library > 0) && (
                <span className="block text-muted-foreground mt-0.5">
                  Preserved without overwriting: {result.skippedExistingCounts.projects} existing cloud project(s), {result.skippedExistingCounts.drawings} drawing(s), and {result.skippedExistingCounts.library} library item(s).
                </span>
              )}
            </div>

            {result.failedItems.length > 0 && (
              <div className="mt-2 flex flex-col gap-2 border-t border-destructive/20 pt-2">
                <span className="font-semibold text-destructive">Failed Items:</span>
                {result.failedItems.map((fail, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-1 rounded border border-destructive/25 bg-destructive/5 p-2.5 text-[11px] text-destructive"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      <span>• <strong>{fail.name}</strong> ({fail.type})</span>
                      {fail.operation && (
                        <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px]">
                          {fail.operation}
                        </span>
                      )}
                      {fail.code && (
                        <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px]">
                          Code: {fail.code}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] opacity-95">
                      {fail.error}
                    </div>
                    {fail.details && (
                      <div className="text-[10px] opacity-80">
                        Details: {fail.details}
                      </div>
                    )}
                    {fail.hint && (
                      <div className="text-[10px] opacity-80">
                        Hint: {fail.hint}
                      </div>
                    )}
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleStartMigration(result.failedItems.map((f) => f.id))}
                  className="mt-1 h-7 w-fit gap-1 text-[11px]"
                >
                  <RefreshCwIcon className="size-3" /> Retry Failed Items
                </Button>
              </div>
            )}
          </div>
        )}

        {localCleared && (
          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
            Local browser cache cleared successfully. All records and drawings are now securely loaded from Supabase Cloud.
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-3 border-t pt-2">
          <Button
            onClick={() => handleStartMigration()}
            disabled={!isCloudConfigured || !user || isMigrating || !inventory?.hasData}
            className="gap-2"
          >
            {isMigrating ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <FolderSyncIcon className="size-4" />
            )}
            Migrate Local Workspace to Cloud
          </Button>

          {result?.success && !localCleared && (
            <>
              {!showClearConfirm ? (
                <Button
                  variant="outline"
                  onClick={() => setShowClearConfirm(true)}
                  className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50"
                >
                  <Trash2Icon className="size-4" />
                  Clear Local Browser Cache
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Confirm clear local storage?</span>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={handleClearLocalData}
                    className="h-8 text-xs"
                  >
                    Yes, Clear
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowClearConfirm(false)}
                    className="h-8 text-xs"
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
