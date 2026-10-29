"use client";

import * as React from "react";
import {
  buildProject,
  loadProjects,
  saveProjects,
  type Project,
  type ProjectInput,
} from "@/lib/projects";
import {
  fetchProjectsFromCloud,
  syncProjectToCloud,
} from "@/lib/repositories/projects-repository";
import { isCloudConfigured } from "@/lib/supabase/client";

/**
 * A tiny subscription-based store so every component (dashboard, projects
 * page, dialogs) shares one project list backed by local storage.
 *
 * Phase 1 keeps data in the browser; a future phase can swap `loadProjects`
 * / `saveProjects` for API calls without touching consumers.
 */

const EMPTY: Project[] = [];

let cache: Project[] | null = null;
let serverCache: Project[] = EMPTY;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Project[] {
  return cache ?? EMPTY;
}

function getServerSnapshot(): Project[] {
  return serverCache;
}

let cloudSyncTriggered = false;

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadProjects();
    serverCache = cache;
    emit();
  }

  if (!cloudSyncTriggered && typeof window !== "undefined" && isCloudConfigured()) {
    cloudSyncTriggered = true;
    fetchProjectsFromCloud()
      .then((cloudProjects) => {
        if (cloudProjects && cloudProjects.length > 0) {
          cache = cloudProjects;
          serverCache = cloudProjects;
          saveProjects(cloudProjects);
          emit();
        }
      })
      .catch((err) => {
        console.warn("Background cloud projects sync warning:", err);
      });
  }
}

export function addProject(input: ProjectInput): Project {
  ensureLoaded();
  const project = buildProject(input);
  const next = [project, ...(cache ?? EMPTY)];
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  // Async sync to Supabase Cloud
  if (isCloudConfigured()) {
    syncProjectToCloud(project).catch((err) => {
      console.warn("Could not sync added project to cloud:", err);
    });
  }

  return project;
}

/**
 * Applies an updater to a single project and persists the result.
 * Returns the updated project, or `null` when the id is unknown.
 * The updater must be pure w.r.t. its argument (returns a new object).
 */
export function updateProject(
  id: string,
  updater: (project: Project) => Project,
): Project | null {
  ensureLoaded();
  let updated: Project | null = null;
  const next = (cache ?? EMPTY).map((project) => {
    if (project.id !== id) {
      return project;
    }
    updated = updater(project);
    return updated;
  });
  if (updated === null) {
    return null;
  }
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  // Async sync to Supabase Cloud
  if (isCloudConfigured() && updated) {
    syncProjectToCloud(updated).catch((err) => {
      console.warn("Could not sync updated project to cloud:", err);
    });
  }

  return updated;
}

export interface UseProjectsResult {
  projects: Project[];
  isLoaded: boolean;
  addProject: (input: ProjectInput) => Project;
  updateProject: (id: string, updater: (project: Project) => Project) => Project | null;
}

export function useProjects(): UseProjectsResult {
  const projects = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const isLoaded = React.useSyncExternalStore(
    subscribe,
    () => cache !== null,
    () => cache !== null,
  );

  React.useEffect(() => {
    ensureLoaded();
  }, []);

  return { projects, isLoaded, addProject, updateProject };
}
