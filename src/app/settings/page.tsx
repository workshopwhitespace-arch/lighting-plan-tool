import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm } from "@/components/settings/settings-form";
import { CloudMigrationCard } from "@/components/settings/cloud-migration-card";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        description="Workspace preferences, cloud synchronization, and local storage management."
      />
      <CloudMigrationCard />
      <SettingsForm />
    </div>
  );
}
