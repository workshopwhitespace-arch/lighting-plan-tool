import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { Project } from "@/lib/projects";

const mockProjects: Project[] = [
  {
    id: "proj-1",
    name: "Harbourview Hotel",
    client: "Harbour Corp",
    notes: "Internal specification note",
    createdAt: "2026-01-15T00:00:00.000Z",
    floors: [
      { id: "fl-1", name: "Ground Floor", fixtures: [] },
      { id: "fl-2", name: "First Floor", fixtures: [] },
    ],
  },
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/dynamic", () => ({
  default: () => function MockDynamicExport() {
    return null;
  },
}));

vi.mock("@/hooks/use-projects", () => ({
  useProjects: () => ({
    projects: mockProjects,
    isLoaded: true,
    addProject: vi.fn((input) => ({
      id: "proj-new",
      name: input.name,
      client: input.client,
      notes: input.notes,
      createdAt: "2026-01-16T00:00:00.000Z",
    })),
  }),
  updateProject: vi.fn(),
  deleteProject: vi.fn(),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => (
    <div data-slot="dialog">{children}</div>
  ),
  DialogTrigger: ({ children }: { children: React.ReactNode }) => (
    <div data-slot="dialog-trigger">{children}</div>
  ),
  DialogContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => (
    <div data-slot="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div data-slot="dialog-header">{children}</div>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div data-slot="dialog-footer">{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

import { EditProjectDialog } from "./edit-project-dialog";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectsView } from "./projects-view";

describe("NewProjectDialog", () => {
  it("renders only Project name field and omits Client and Notes", () => {
    const html = renderToString(
      <NewProjectDialog
        addProject={vi.fn()}
        trigger={<button type="button">New project</button>}
      />,
    );

    expect(html).toContain("Project name");
    expect(html).toContain('id="project-name"');
    expect(html).toContain("Create project");
    expect(html).not.toContain('id="project-client"');
    expect(html).not.toContain('id="project-notes"');
    expect(html).not.toContain(">Client<");
    expect(html).not.toContain(">Notes<");
  });
});

describe("EditProjectDialog", () => {
  it("renders only Project name, Cancel, and Save changes without Client or Notes fields", () => {
    const html = renderToString(
      <EditProjectDialog
        project={mockProjects[0]}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(html).toContain("Edit project details");
    expect(html).toContain("Project name");
    expect(html).toContain(`id="edit-proj-name-${mockProjects[0].id}"`);
    expect(html).toContain("Cancel");
    expect(html).toContain("Save changes");
    expect(html).not.toContain(`id="edit-proj-client-${mockProjects[0].id}"`);
    expect(html).not.toContain(`id="edit-proj-notes-${mockProjects[0].id}"`);
    expect(html).not.toContain(">Client<");
    expect(html).not.toContain(">Notes<");
    expect(html).not.toContain("Harbour Corp");
    expect(html).not.toContain("Internal specification note");
  });
});

describe("ProjectsView", () => {
  it("renders Project, Floors, Created, Actions columns without Client/Notes and includes Export PPTX / PDF", () => {
    const html = renderToString(<ProjectsView />);

    expect(html).toContain(">Project<");
    expect(html).toContain(">Floors<");
    expect(html).toContain(">Created<");
    expect(html).toContain(">Actions<");

    expect(html).not.toContain(">Client<");
    expect(html).not.toContain(">Notes<");
    expect(html).not.toContain("Harbour Corp");
    expect(html).not.toContain("Internal specification note");

    expect(html).toContain("Harbourview Hotel");
    expect(html).toContain("Open editor");
    expect(html).toContain("Export PPTX / PDF");
    expect(html).toContain('aria-label="Export PPTX / PDF for Harbourview Hotel"');
    expect(html).toContain('aria-label="Edit Harbourview Hotel"');
    expect(html).toContain('aria-label="Delete Harbourview Hotel"');
  });
});
