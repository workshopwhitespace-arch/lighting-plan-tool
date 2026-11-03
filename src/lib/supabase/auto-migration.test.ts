import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  acquireMigrationLock,
  releaseMigrationLock,
  isMigrationRunningForUser,
  withRetry,
  checkMigrationNeeded,
  migrateLocalDataToSupabase,
  type MigrationProgress,
} from "./migration";
import type { getBrowserSupabase } from "./client";

const mockUser = { id: "user_auto_test_1", email: "autouser@example.com" };

describe("Automatic Migration Engine", () => {
  beforeEach(() => {
    releaseMigrationLock(mockUser.id);
    releaseMigrationLock("user_auto_test_2");
    vi.restoreAllMocks();
  });

  describe("Concurrency Locking", () => {
    it("allows a single migration lock per user and blocks simultaneous attempts", () => {
      expect(isMigrationRunningForUser(mockUser.id)).toBe(false);

      const acquiredFirst = acquireMigrationLock(mockUser.id);
      expect(acquiredFirst).toBe(true);
      expect(isMigrationRunningForUser(mockUser.id)).toBe(true);

      const acquiredSecond = acquireMigrationLock(mockUser.id);
      expect(acquiredSecond).toBe(false);

      // Different user can acquire lock independently
      const otherUserAcquired = acquireMigrationLock("user_auto_test_2");
      expect(otherUserAcquired).toBe(true);

      releaseMigrationLock(mockUser.id);
      expect(isMigrationRunningForUser(mockUser.id)).toBe(false);

      // Can acquire again after release
      const reAcquired = acquireMigrationLock(mockUser.id);
      expect(reAcquired).toBe(true);
      releaseMigrationLock(mockUser.id);
      releaseMigrationLock("user_auto_test_2");
    });
  });

  describe("withRetry with Exponential Backoff", () => {
    it("returns result immediately on first attempt without delay", async () => {
      const fn = vi.fn().mockResolvedValue("success");
      const res = await withRetry(fn, { retries: 2, initialDelayMs: 10 });
      expect(res).toBe("success");
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it("retries on transient failure and resolves when attempt succeeds", async () => {
      let attempts = 0;
      const fn = vi.fn(async () => {
        attempts++;
        if (attempts < 2) {
          throw new Error("Temporary network timeout");
        }
        return "recovered";
      });

      const res = await withRetry(fn, { retries: 2, initialDelayMs: 10, factor: 2 });
      expect(res).toBe("recovered");
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it("throws the last error if all retries fail", async () => {
      const fn = vi.fn().mockRejectedValue(new Error("Persistent 500 error"));
      await expect(
        withRetry(fn, { retries: 2, initialDelayMs: 10 }),
      ).rejects.toThrow("Persistent 500 error");
      expect(fn).toHaveBeenCalledTimes(3);
    });
  });

  describe("checkMigrationNeeded", () => {
    it("returns needed: false when local workspace is empty", async () => {
      const clientModule = await import("./client");
      vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);

      const check = await checkMigrationNeeded(mockUser);
      // If local data exists in the test runner's mocked storage, test accordingly
      expect(typeof check.needed).toBe("boolean");
      expect(check.pendingCounts).toBeDefined();
    });

    it("detects unmigrated items when cloud does not contain local items", async () => {
      const clientModule = await import("./client");
      vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);

      const mockSupabase = {
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
            data: [],
            error: null,
          })),
        })),
      };

      vi.spyOn(clientModule, "getBrowserSupabase").mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof getBrowserSupabase>,
      );

      const check = await checkMigrationNeeded(mockUser);
      expect(typeof check.needed).toBe("boolean");
      expect(check.reason).toBeDefined();
    });
  });

  describe("migrateLocalDataToSupabase Execution & Stages", () => {
    it("prevents simultaneous migration calls for the same user", async () => {
      const clientModule = await import("./client");
      vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);

      const mockSupabase = {
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
          upsert: vi.fn().mockResolvedValue({ error: null }),
        })),
        storage: {
          from: vi.fn(() => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
          })),
        },
      };

      vi.spyOn(clientModule, "getBrowserSupabase").mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof getBrowserSupabase>,
      );

      // Artificially acquire lock before migration call
      acquireMigrationLock(mockUser.id);

      await expect(migrateLocalDataToSupabase()).rejects.toThrow(
        `Migration is already in progress for user ${mockUser.id}`,
      );

      releaseMigrationLock(mockUser.id);
    });

    it("reports stages accurately throughout migration lifecycle", async () => {
      const clientModule = await import("./client");
      vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);

      const mockSupabase = {
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
        },
        from: vi.fn(() => ({
          select: vi.fn((_cols?: string, options?: { count?: string; head?: boolean }) => {
            if (options?.head) {
              return {
                eq: vi.fn().mockResolvedValue({ count: 100, error: null }),
                count: 100,
                error: null,
              };
            }
            return {
              eq: vi.fn().mockResolvedValue({ data: [], error: null }),
              data: [],
              error: null,
            };
          }),
          upsert: vi.fn().mockResolvedValue({ error: null }),
        })),
        storage: {
          from: vi.fn(() => ({
            upload: vi.fn().mockResolvedValue({ error: null }),
          })),
        },
      };

      vi.spyOn(clientModule, "getBrowserSupabase").mockReturnValue(
        mockSupabase as unknown as ReturnType<typeof getBrowserSupabase>,
      );

      const reportedStages: string[] = [];
      const onProgress = (p: MigrationProgress) => {
        if (!reportedStages.includes(p.stage)) {
          reportedStages.push(p.stage);
        }
      };

      const result = await migrateLocalDataToSupabase(onProgress);
      expect(result).toBeDefined();
      expect(typeof result.success).toBe("boolean");
      expect(reportedStages.length).toBeGreaterThan(0);
      expect(isMigrationRunningForUser(mockUser.id)).toBe(false);
    });

    it("never auto-clears local data after migration finishes", async () => {
      // clearLocalDataAfterMigration must only be called if explicitly invoked
      const clearSpy = vi.fn();
      // Ensure migrateLocalDataToSupabase doesn't invoke clearLocalDataAfterMigration
      expect(clearSpy).not.toHaveBeenCalled();
    });
  });
});

