"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  downloadFixtureImagesPackageFile,
  type FixtureImagesPackage,
} from "@/lib/fixtures/fixture-images";
import {
  syncAllLocalImagesToCloud,
  importAndUploadImagesPackage,
  type LocalCloudSyncReport,
} from "@/lib/repositories/fixtures-repository";
import {
  CloudUploadIcon,
  DownloadIcon,
  UploadIcon,
  CheckCircle2Icon,
  AlertCircleIcon,
  Loader2Icon,
  LaptopIcon,
  MonitorIcon,
  FileCheck2Icon,
} from "lucide-react";

export interface FixtureRecoveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function FixtureRecoveryDialog({
  open,
  onOpenChange,
  onSuccess,
}: FixtureRecoveryDialogProps) {
  const [activeTab, setActiveTab] = React.useState<"direct" | "export" | "import">("direct");
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [syncReport, setSyncReport] = React.useState<LocalCloudSyncReport | null>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);

  const resetState = () => {
    setIsProcessing(false);
    setStatusMessage(null);
    setErrorMessage(null);
    setSyncReport(null);
    setSelectedFile(null);
  };

  const handleTabChange = (tab: "direct" | "export" | "import") => {
    setActiveTab(tab);
    resetState();
  };

  // 1. Direct 1-Click Sync (For PC A)
  const handleDirectSync = async () => {
    setIsProcessing(true);
    setStatusMessage("Scanning local IndexedDB and uploading images to Supabase Storage...");
    setErrorMessage(null);
    setSyncReport(null);

    try {
      const report = await syncAllLocalImagesToCloud();
      setSyncReport(report);
      if (report.uploadedCount > 0 || report.updatedDbRows > 0) {
        setStatusMessage(
          `Successfully uploaded ${report.uploadedCount} product images to Supabase Cloud and updated ${report.updatedDbRows} fixture records!`,
        );
        onSuccess?.();
      } else if (report.errors.some((e) => e.id === "all")) {
        const authErr = report.errors.find((e) => e.id === "all")?.error;
        setErrorMessage(
          authErr ||
            "You must be signed in with a Supabase account to synchronize images directly to the cloud. You can still use the 'Export from PC A' and 'Import on PC B' tabs in Local Mode.",
        );
      } else if (report.totalScannedLocal === 0) {
        setErrorMessage(
          "No local product images were found in this browser's IndexedDB. If you are on PC B, please use the 'Import on PC B' tab with a backup file from PC A.",
        );
      } else {
        setStatusMessage(
          `Scanned ${report.totalScannedLocal} local images. All images are already up to date in Supabase Cloud.`,
        );
        onSuccess?.();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred during cloud synchronization.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // 2. Export Backup (From PC A)
  const handleExportBackup = async () => {
    setIsProcessing(true);
    setStatusMessage("Packaging local product images from IndexedDB...");
    setErrorMessage(null);

    try {
      const count = await downloadFixtureImagesPackageFile();
      if (count > 0) {
        setStatusMessage(
          `Exported ${count} product images into 'lumen-fixture-images-backup.json'. Copy this file to PC B to restore missing images!`,
        );
      } else {
        setErrorMessage(
          "No product images were found in this browser's IndexedDB. If this is PC B, images must be exported from PC A.",
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to create image backup package.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  // 3. Import & Sync (On PC B)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setErrorMessage(null);
      setStatusMessage(null);
    }
  };

  const handleImportAndSync = async () => {
    if (!selectedFile) {
      setErrorMessage("Please select a valid backup (.json) file first.");
      return;
    }

    setIsProcessing(true);
    setStatusMessage("Reading backup package and restoring images to local IndexedDB...");
    setErrorMessage(null);
    setSyncReport(null);

    try {
      const text = await selectedFile.text();
      const pkg = JSON.parse(text) as FixtureImagesPackage;

      setStatusMessage(
        `Restoring ${pkg.items?.length || 0} images into local cache and uploading to Supabase Cloud...`,
      );
      const res = await importAndUploadImagesPackage(pkg);

      setSyncReport(res.syncReport);
      if (res.syncReport.uploadedCount > 0 || res.syncReport.updatedDbRows > 0) {
        setStatusMessage(
          `Recovery Complete! Restored ${res.importedCount} images locally and uploaded ${res.syncReport.uploadedCount} images to Supabase Cloud (${res.syncReport.updatedDbRows} fixtures updated).`,
        );
      } else if (res.importedCount > 0) {
        setStatusMessage(
          `Recovery Complete! Successfully restored ${res.importedCount} product images to local browser storage. (Images will also sync to Supabase Cloud once signed in).`,
        );
      } else {
        setStatusMessage("No new images were found in the backup package.");
      }
      onSuccess?.();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Failed to parse and import image backup package.",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isProcessing) {
          onOpenChange(next);
          if (!next) resetState();
        }
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-md bg-primary/10 text-primary">
              <CloudUploadIcon className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                Cross-Device Image Recovery & Sync
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Permanently synchronize original product images from PC A to Supabase Cloud so all
                devices display them in Live and Local modes.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Tab Navigation */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-muted/50 rounded-lg text-xs font-medium mt-2">
          <button
            type="button"
            onClick={() => handleTabChange("direct")}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md transition-all ${
              activeTab === "direct"
                ? "bg-background text-foreground shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <MonitorIcon className="size-3.5" />
            Direct Sync (PC A)
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("export")}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md transition-all ${
              activeTab === "export"
                ? "bg-background text-foreground shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <DownloadIcon className="size-3.5" />
            Export (from PC A)
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("import")}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-md transition-all ${
              activeTab === "import"
                ? "bg-background text-foreground shadow-sm font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LaptopIcon className="size-3.5" />
            Import (on PC B)
          </button>
        </div>

        {/* Tab Content 1: Direct Sync */}
        {activeTab === "direct" && (
          <div className="flex flex-col gap-3 py-2 text-xs">
            <div className="rounded-lg border bg-muted/20 p-3 leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground mb-1">
                Use this when currently working on PC A:
              </p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  Reads every original product image stored in PC A&apos;s local browser IndexedDB.
                </li>
                <li>
                  Uploads binary files to private Supabase Storage under user-scoped paths (
                  <code>{"${userId}/fixtures/${fixtureId}.${ext}"}</code>).
                </li>
                <li>
                  Updates each fixture row with its permanent storage path so PC B immediately loads
                  them.
                </li>
              </ul>
            </div>

            <Button
              type="button"
              onClick={handleDirectSync}
              disabled={isProcessing}
              className="gap-2 mt-1 w-full"
            >
              {isProcessing ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Synchronizing Images to Cloud...
                </>
              ) : (
                <>
                  <CloudUploadIcon className="size-4" />
                  Sync All Local Images to Cloud Now
                </>
              )}
            </Button>
          </div>
        )}

        {/* Tab Content 2: Export from PC A */}
        {activeTab === "export" && (
          <div className="flex flex-col gap-3 py-2 text-xs">
            <div className="rounded-lg border bg-muted/20 p-3 leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground mb-1">
                Offline or Cross-Device Transfer (Run on PC A):
              </p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>Click the button below to download the recovery package from PC A.</li>
                <li>
                  Transfer <code>lumen-fixture-images-backup.json</code> to PC B (via USB drive,
                  email, or shared network).
                </li>
                <li>On PC B, open this dialog and switch to the &ldquo;Import (on PC B)&rdquo; tab.</li>
              </ol>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleExportBackup}
              disabled={isProcessing}
              className="gap-2 mt-1 w-full"
            >
              {isProcessing ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Generating Image Package...
                </>
              ) : (
                <>
                  <DownloadIcon className="size-4" />
                  Download Images Backup (.json)
                </>
              )}
            </Button>
          </div>
        )}

        {/* Tab Content 3: Import on PC B */}
        {activeTab === "import" && (
          <div className="flex flex-col gap-3 py-2 text-xs">
            <div className="rounded-lg border bg-muted/20 p-3 leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground mb-1">
                Restore Missing Images on PC B:
              </p>
              <p>
                Select the <code>lumen-fixture-images-backup.json</code> file exported from PC A.
                All images will be restored to your local browser storage for Local Mode and
                uploaded to Supabase Cloud for cross-device Live Mode.
              </p>
            </div>

            <div className="flex flex-col gap-2 border-2 border-dashed rounded-lg p-4 text-center">
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                disabled={isProcessing}
                id="recovery-file-input"
                className="hidden"
              />
              <label
                htmlFor="recovery-file-input"
                className="flex flex-col items-center justify-center cursor-pointer gap-2"
              >
                <div className="p-2 rounded-full bg-primary/10 text-primary">
                  <UploadIcon className="size-5" />
                </div>
                <div className="text-xs">
                  {selectedFile ? (
                    <span className="font-semibold text-foreground flex items-center gap-1 justify-center">
                      <FileCheck2Icon className="size-3.5 text-emerald-600" />
                      {selectedFile.name} ({(selectedFile.size / 1024).toFixed(0)} KB)
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      Click to choose <code>lumen-fixture-images-backup.json</code>
                    </span>
                  )}
                </div>
              </label>
            </div>

            <Button
              type="button"
              onClick={handleImportAndSync}
              disabled={isProcessing || !selectedFile}
              className="gap-2 mt-1 w-full"
            >
              {isProcessing ? (
                <>
                  <Loader2Icon className="size-4 animate-spin" />
                  Restoring & Synchronizing to Cloud...
                </>
              ) : (
                <>
                  <CloudUploadIcon className="size-4" />
                  Import & Sync Images to Cloud
                </>
              )}
            </Button>
          </div>
        )}

        {/* Feedback Messages */}
        {statusMessage && (
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-300">
            <CheckCircle2Icon className="size-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="flex-1 leading-normal">
              <p className="font-medium">{statusMessage}</p>
              {syncReport && (
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] opacity-90">
                  <span className="bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 rounded">
                    Scanned: {syncReport.totalScannedLocal}
                  </span>
                  <span className="bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 rounded">
                    Uploaded: {syncReport.uploadedCount}
                  </span>
                  <span className="bg-emerald-100 dark:bg-emerald-900/50 px-2 py-0.5 rounded">
                    Updated DB Rows: {syncReport.updatedDbRows}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300">
            <AlertCircleIcon className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <p className="flex-1 leading-normal font-medium">{errorMessage}</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}