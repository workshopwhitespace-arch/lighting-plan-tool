import { ProjectsView } from "@/components/projects/projects-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Projects",
};

export default function ProjectsPage() {
  return <ProjectsView />;
}
