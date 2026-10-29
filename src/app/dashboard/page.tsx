import { DashboardStats } from "@/components/dashboard/dashboard-stats";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { WorkflowCard } from "@/components/dashboard/workflow-card";
import { RecentProjects } from "@/components/projects/recent-projects";
import { PageHeader } from "@/components/shared/page-header";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description="Overview of your lighting planning workspace."
      />
      <DashboardStats />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentProjects />
        </div>
        <div className="flex flex-col gap-6">
          <div className="rounded-xl border bg-card p-4">
            <h2 className="text-sm font-semibold tracking-tight">
              Quick actions
            </h2>
            <p className="mb-3 text-xs text-muted-foreground">
              Common starting points.
            </p>
            <QuickActions />
          </div>
          <WorkflowCard />
        </div>
      </div>
    </div>
  );
}
