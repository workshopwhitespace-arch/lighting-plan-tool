import { FixturesView } from "@/components/fixtures/fixtures-view";
import { PageHeader } from "@/components/shared/page-header";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Fixture Library",
};

export default function FixturesPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fixture Library"
        description="Manage the luminaire specifications, symbols and electrical ratings used across all lighting plans."
      />
      <FixturesView />
    </div>
  );
}
