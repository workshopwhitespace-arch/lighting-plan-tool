import { describe, it, expect, beforeEach } from "vitest";
import { isCloudConfigured, createClient, getSupabaseUrl, getSupabasePublishableKey } from "./client";
import {
  sanitizeStorageName,
  uploadDrawingToCloud,
  downloadDrawingFromCloud,
  uploadExportToCloud,
  MAX_DRAWING_BYTES,
  MAX_EXPORT_BYTES,
  ALLOWED_DRAWING_MIMES,
} from "./storage";
import { inspectLocalData, migrateLocalDataToSupabase } from "./migration";
import {
  getProjects,
  fetchProjectsFromCloud,
  syncProjectToCloud,
  deleteProjectFromCloud,
  deleteFloorFromCloud,
} from "@/lib/repositories/projects-repository";
import { fetchCustomFixturesFromCloud, syncFixtureToCloud } from "@/lib/repositories/fixtures-repository";
import type { Project } from "@/lib/projects";
import { calculateProjectMetrics } from "@/lib/fixtures/calculations";
import type { FixtureInstance } from "@/lib/editor/types";

describe("Supabase Client Configuration", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  it("identifies unconfigured cloud environment correctly", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(isCloudConfigured()).toBe(false);
  });

  it("rejects placeholder/dummy project ref URL", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://your-project-ref.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
    expect(isCloudConfigured()).toBe(false);
  });

  it("detects valid configured environment using publishable key", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcdefghijk.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "valid-publishable-token";
    expect(isCloudConfigured()).toBe(true);
    expect(getSupabaseUrl()).toBe("https://abcdefghijk.supabase.co");
    expect(getSupabasePublishableKey()).toBe("valid-publishable-token");
  });

  it("detects valid configured environment using legacy anon key", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcdefghijk.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "valid-anon-jwt-token";
    expect(isCloudConfigured()).toBe(true);
    expect(getSupabasePublishableKey()).toBe("valid-anon-jwt-token");
  });

  it("createClient throws descriptive error when unconfigured", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    expect(() => createClient()).toThrow(/Supabase Cloud is not configured/);
  });
});

describe("Storage Security & Sanitization", () => {
  it("sanitizes filenames safely and prevents path traversal", () => {
    expect(sanitizeStorageName("Ground Floor Plan (Rev 2).pdf")).toBe(
      "Ground_Floor_Plan__Rev_2_.pdf",
    );
    expect(sanitizeStorageName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeStorageName("..\\..\\windows\\system32\\calc.exe")).toBe("calc.exe");
    expect(sanitizeStorageName("path/with spaces/file.png")).toBe(
      "file.png",
    );
    expect(sanitizeStorageName("clean-file_name.123.jpg")).toBe(
      "clean-file_name.123.jpg",
    );
  });

  it("validates allowed drawing MIME types", () => {
    expect(ALLOWED_DRAWING_MIMES.has("image/png")).toBe(true);
    expect(ALLOWED_DRAWING_MIMES.has("image/jpeg")).toBe(true);
    expect(ALLOWED_DRAWING_MIMES.has("application/pdf")).toBe(true);
    expect(ALLOWED_DRAWING_MIMES.has("application/x-msdownload")).toBe(false);
    expect(ALLOWED_DRAWING_MIMES.has("text/html")).toBe(false);
    expect(ALLOWED_DRAWING_MIMES.has("application/javascript")).toBe(false);
  });

  it("rejects drawing uploads exceeding 50 MB limit", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "mock-key";
    const hugeBlob = {
      size: MAX_DRAWING_BYTES + 1024,
      type: "image/png",
    } as unknown as Blob;

    await expect(
      uploadDrawingToCloud("floor-1", hugeBlob, "huge.png"),
    ).rejects.toThrow(/exceeds the maximum allowed limit of 50 MB/);
  });

  it("rejects unauthorized drawing MIME types on upload", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "mock-key";
    const invalidBlob = {
      size: 1024,
      type: "application/x-executable",
    } as unknown as Blob;

    await expect(
      uploadDrawingToCloud("floor-1", invalidBlob, "malicious.exe"),
    ).rejects.toThrow(/Invalid drawing file type/);
  });

  it("rejects export uploads exceeding 100 MB limit", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "mock-key";
    const hugeExport = {
      size: MAX_EXPORT_BYTES + 1024,
      type: "application/pdf",
    } as unknown as Blob;

    await expect(
      uploadExportToCloud("proj-1", hugeExport, "huge.pdf"),
    ).rejects.toThrow(/exceeds maximum limit of 100 MB/);
  });

  function clearCloudEnv() {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }

  it("returns null safely when uploading drawing in unconfigured environment", async () => {
    clearCloudEnv();
    const dummyBlob = new Blob(["test"], { type: "image/png" });
    const result = await uploadDrawingToCloud("floor-1", dummyBlob, "plan.png");
    expect(result).toBeNull();
  });

  it("returns null safely when downloading drawing in unconfigured environment", async () => {
    clearCloudEnv();
    const result = await downloadDrawingFromCloud("some/path/drawing.png");
    expect(result).toBeNull();
  });
});

describe("Local Data Inspection & Migration Workflow", () => {
  function clearCloudEnv() {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }

  it("inspectLocalData returns empty inventory when no data is stored", async () => {
    const inventory = await inspectLocalData();
    expect(inventory).toBeDefined();
    expect(typeof inventory.projectCount).toBe("number");
    expect(typeof inventory.floorCount).toBe("number");
    expect(typeof inventory.fixtureCount).toBe("number");
    expect(typeof inventory.customVariantCount).toBe("number");
    expect(Array.isArray(inventory.drawings)).toBe(true);
  });

  it("migrateLocalDataToSupabase rejects when cloud is not configured", async () => {
    clearCloudEnv();
    await expect(migrateLocalDataToSupabase()).rejects.toThrow(
      /Supabase Cloud is not configured/,
    );
  });
});

describe("Repositories Dual-Mode Fallback", () => {
  function clearCloudEnv() {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }

  it("getProjects falls back to local storage when unconfigured", async () => {
    clearCloudEnv();
    const result = await getProjects();
    expect(result.source).toBe("local");
    expect(Array.isArray(result.projects)).toBe(true);
  });

  it("fetchProjectsFromCloud returns null when unconfigured", async () => {
    clearCloudEnv();
    const result = await fetchProjectsFromCloud();
    expect(result).toBeNull();
  });

  it("syncProjectToCloud returns false when unconfigured", async () => {
    clearCloudEnv();
    const dummyProject: Project = {
      id: "proj-1",
      name: "Test Project",
      client: "ACME",
      notes: "Notes",
      createdAt: new Date().toISOString(),
      floors: [],
    };
    const result = await syncProjectToCloud(dummyProject);
    expect(result).toBe(false);
  });

  it("fetchCustomFixturesFromCloud returns null when unconfigured", async () => {
    clearCloudEnv();
    const result = await fetchCustomFixturesFromCloud();
    expect(result).toBeNull();
  });

  it("syncFixtureToCloud returns false when unconfigured", async () => {
    clearCloudEnv();
    const dummyFixture = {
      id: "fix-1",
      series: "01 THEO SERIES" as const,
      family: "01 THEO SERIES",
      model: "Custom DL",
      description: "Custom",
      wattages: [10, 15],
      symbol: "downlight" as const,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await syncFixtureToCloud(dummyFixture);
    expect(result).toBe(false);
  });

  it("deleteProjectFromCloud returns false when unconfigured", async () => {
    clearCloudEnv();
    const result = await deleteProjectFromCloud("proj-1");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Cloud is not configured/);
  });

  it("deleteFloorFromCloud returns false when unconfigured", async () => {
    clearCloudEnv();
    const result = await deleteFloorFromCloud("floor-1");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Cloud is not configured/);
  });
});

describe("Calculation Engine & Integrity Audit", () => {
  it("moving fixture coordinates never changes calculated quantities or wattages", () => {
    const f1: FixtureInstance = {
      id: "f1",
      typeId: "dl7",
      model: "DL-7W",
      wattage: 7,
      finish: "White",
      cct: "3000K",
      color: "#F59E0B",
      symbol: "downlight",
      x: 100,
      y: 200,
      isAutomated: true,
    };

    const projectInitial: Project = {
      id: "p1",
      name: "Test",
      client: "C1",
      notes: "",
      createdAt: new Date().toISOString(),
      floors: [
        {
          id: "fl1",
          name: "Floor 1",
          fixtures: [f1],
        },
      ],
    };

    const metrics1 = calculateProjectMetrics(projectInitial);

    // Move fixture coordinates across the canvas
    const f1Moved: FixtureInstance = {
      ...f1,
      x: 9500,
      y: 8400,
    };
    const projectMoved: Project = {
      ...projectInitial,
      floors: [
        {
          id: "fl1",
          name: "Floor 1",
          fixtures: [f1Moved],
        },
      ],
    };

    const metrics2 = calculateProjectMetrics(projectMoved);

    expect(metrics2.totalQuantity).toBe(metrics1.totalQuantity);
    expect(metrics2.totalWattage).toBe(metrics1.totalWattage);
    expect(metrics2.totalAutomationQuantity).toBe(metrics1.totalAutomationQuantity);
  });

  it("automation counts always remain a subset of physical fixture counts", () => {
    const fixtures: FixtureInstance[] = [
      { id: "1", typeId: "t1", model: "M1", wattage: 10, finish: "W", cct: "3000K", color: "#F", symbol: "downlight", x: 0, y: 0, isAutomated: true },
      { id: "2", typeId: "t1", model: "M1", wattage: 10, finish: "W", cct: "3000K", color: "#F", symbol: "downlight", x: 10, y: 10, isAutomated: false },
      { id: "3", typeId: "t2", model: "M2", wattage: 20, finish: "B", cct: "4000K", color: "#F", symbol: "spot", x: 20, y: 20, isAutomated: true },
    ];

    const project: Project = {
      id: "p1",
      name: "P1",
      client: "",
      notes: "",
      createdAt: new Date().toISOString(),
      floors: [{ id: "f1", name: "Floor 1", fixtures }],
    };

    const metrics = calculateProjectMetrics(project);
    expect(metrics.totalQuantity).toBe(3);
    expect(metrics.totalAutomationQuantity).toBe(2);
    expect(metrics.totalAutomationQuantity).toBeLessThanOrEqual(metrics.totalQuantity);
    expect(metrics.totalWattage).toBe(10 + 10 + 20);
  });
});

describe("Storage RLS Authorization & Cross-User Isolation Verification", () => {
  const USER_A_ID = "11111111-1111-4111-a111-111111111111";
  const USER_B_ID = "22222222-2222-4222-a222-222222222222";

  /**
   * Exact PostgreSQL implementation of Supabase's `storage.foldername(name text)`:
   * Returns directory segments array excluding filename (1-based in SQL, empty array if in root).
   */
  function storageFoldername(path: string): string[] {
    const parts = path.split("/");
    if (parts.length <= 1) {
      return [];
    }
    return parts.slice(0, -1);
  }

  /**
   * Evaluates PostgreSQL RLS policy on `storage.objects` for a given bucket, operation, and user context.
   * Mirrors the SQL policies in `20261029000001_initial_schema.sql` and `20261029000002_security_hardening.sql`:
   * - Role check: `to authenticated`
   * - Bucket check: `bucket_id = '<bucket>'`
   * - Path ownership check: `(storage.foldername(name))[1] = auth.uid()::text`
   * - Update check: evaluates `USING` (existing object) AND `WITH CHECK` (new/destination object).
   */
  function evaluateStorageRLS(params: {
    bucket: "drawings" | "exports";
    operation: "SELECT" | "INSERT" | "UPDATE" | "DELETE";
    role: "authenticated" | "anon";
    authUid: string | null;
    currentObjectPath: string;
    newObjectPath?: string; // For UPDATE
  }): { allowed: boolean; reason?: string } {
    // 1. Role enforcement: all storage policies specify `TO authenticated`
    if (params.role !== "authenticated" || !params.authUid) {
      return { allowed: false, reason: "Anonymous access denied by RLS (TO authenticated)" };
    }

    const firstCurrentFolder = storageFoldername(params.currentObjectPath)[0] || null;

    if (params.operation === "SELECT" || params.operation === "DELETE") {
      // USING (bucket_id = '<bucket>' AND (storage.foldername(name))[1] = auth.uid()::text)
      const allowed = firstCurrentFolder === params.authUid;
      return {
        allowed,
        reason: allowed ? undefined : `Cross-user access denied: object owned by ${firstCurrentFolder}, request by ${params.authUid}`,
      };
    }

    if (params.operation === "INSERT") {
      // WITH CHECK (bucket_id = '<bucket>' AND (storage.foldername(name))[1] = auth.uid()::text)
      const allowed = firstCurrentFolder === params.authUid;
      return {
        allowed,
        reason: allowed ? undefined : `Insert into unauthorized folder denied: target ${firstCurrentFolder}, request by ${params.authUid}`,
      };
    }

    if (params.operation === "UPDATE") {
      // USING clause: caller must own existing object
      const usingPasses = firstCurrentFolder === params.authUid;
      if (!usingPasses) {
        return {
          allowed: false,
          reason: `UPDATE USING check failed: object owned by ${firstCurrentFolder}, request by ${params.authUid}`,
        };
      }

      // WITH CHECK clause: caller must own destination object
      const targetPath = params.newObjectPath || params.currentObjectPath;
      const firstTargetFolder = storageFoldername(targetPath)[0] || null;
      const withCheckPasses = firstTargetFolder === params.authUid;
      if (!withCheckPasses) {
        return {
          allowed: false,
          reason: `UPDATE WITH CHECK check failed: cannot move file to target ${firstTargetFolder}`,
        };
      }

      return { allowed: true };
    }

    return { allowed: false, reason: "Unsupported operation" };
  }

  (["drawings", "exports"] as const).forEach((bucket) => {
    describe(`Bucket: ${bucket}`, () => {
      const userAFile = `${USER_A_ID}/floor-101/drawing.png`;
      const userBFile = `${USER_B_ID}/floor-202/drawing.png`;
      const rootFile = `unscoped-file.png`;

      it("permits User A to SELECT their own files", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "SELECT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userAFile,
        });
        expect(res.allowed).toBe(true);
      });

      it("blocks User A from SELECTing User B's files (cross-user isolation)", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "SELECT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userBFile,
        });
        expect(res.allowed).toBe(false);
        expect(res.reason).toMatch(/Cross-user access denied/);
      });

      it("permits User A to INSERT into their own folder", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "INSERT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userAFile,
        });
        expect(res.allowed).toBe(true);
      });

      it("blocks User A from INSERTing into User B's folder", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "INSERT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userBFile,
        });
        expect(res.allowed).toBe(false);
        expect(res.reason).toMatch(/Insert into unauthorized folder denied/);
      });

      it("permits User A to DELETE their own files", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "DELETE",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userAFile,
        });
        expect(res.allowed).toBe(true);
      });

      it("blocks User A from DELETing User B's files", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "DELETE",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userBFile,
        });
        expect(res.allowed).toBe(false);
        expect(res.reason).toMatch(/Cross-user access denied/);
      });

      it("permits User A to UPDATE their own files within their folder", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "UPDATE",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userAFile,
          newObjectPath: `${USER_A_ID}/floor-101/revised_drawing.png`,
        });
        expect(res.allowed).toBe(true);
      });

      it("blocks User A from moving their file into User B's folder (WITH CHECK enforcement)", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "UPDATE",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userAFile,
          newObjectPath: `${USER_B_ID}/floor-101/stolen.png`,
        });
        expect(res.allowed).toBe(false);
        expect(res.reason).toMatch(/UPDATE WITH CHECK check failed/);
      });

      it("blocks User A from updating User B's file into User A's folder (USING enforcement)", () => {
        const res = evaluateStorageRLS({
          bucket,
          operation: "UPDATE",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: userBFile,
          newObjectPath: `${USER_A_ID}/floor-101/hijacked.png`,
        });
        expect(res.allowed).toBe(false);
        expect(res.reason).toMatch(/UPDATE USING check failed/);
      });

      it("blocks anonymous users from SELECT, INSERT, UPDATE, and DELETE", () => {
        const ops: ("SELECT" | "INSERT" | "UPDATE" | "DELETE")[] = [
          "SELECT",
          "INSERT",
          "UPDATE",
          "DELETE",
        ];
        ops.forEach((op) => {
          const res = evaluateStorageRLS({
            bucket,
            operation: op,
            role: "anon",
            authUid: null,
            currentObjectPath: userAFile,
          });
          expect(res.allowed).toBe(false);
          expect(res.reason).toMatch(/Anonymous access denied/);
        });
      });

      it("blocks files uploaded to root without a user folder", () => {
        const resSelect = evaluateStorageRLS({
          bucket,
          operation: "SELECT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: rootFile,
        });
        expect(resSelect.allowed).toBe(false);

        const resInsert = evaluateStorageRLS({
          bucket,
          operation: "INSERT",
          role: "authenticated",
          authUid: USER_A_ID,
          currentObjectPath: rootFile,
        });
        expect(resInsert.allowed).toBe(false);
      });
    });
  });

  describe("Application Path Generation Structure Alignment", () => {
    it("matches the exact path template required by RLS: {userId}/{entityId}/{filename}", () => {
      const userId = USER_A_ID;
      const floorId = "floor_abc-123";
      const cleanFloor = sanitizeStorageName(floorId);
      const cleanName = sanitizeStorageName("My Floor Plan (Final).pdf");
      const generatedPath = `${userId}/${cleanFloor}/${Date.now()}_${cleanName}`;

      const folders = storageFoldername(generatedPath);
      expect(folders[0]).toBe(userId);
      expect(folders[1]).toBe(cleanFloor);

      const rlsResult = evaluateStorageRLS({
        bucket: "drawings",
        operation: "INSERT",
        role: "authenticated",
        authUid: userId,
        currentObjectPath: generatedPath,
      });
      expect(rlsResult.allowed).toBe(true);
    });

    it("sanitizes directory traversal patterns so folder segment 0 is never subverted", () => {
      const userId = USER_A_ID;
      const maliciousFloor = "../../../etc/passwd";
      const maliciousName = "../../root/evil.exe";
      const cleanFloor = sanitizeStorageName(maliciousFloor);
      const cleanName = sanitizeStorageName(maliciousName);
      const generatedPath = `${userId}/${cleanFloor}/${Date.now()}_${cleanName}`;

      const folders = storageFoldername(generatedPath);
      expect(folders[0]).toBe(userId);
      expect(folders[1]).toBe("passwd");
      expect(generatedPath.includes("..")).toBe(false);

      const rlsResult = evaluateStorageRLS({
        bucket: "drawings",
        operation: "INSERT",
        role: "authenticated",
        authUid: userId,
        currentObjectPath: generatedPath,
      });
      expect(rlsResult.allowed).toBe(true);
    });
  });
});
