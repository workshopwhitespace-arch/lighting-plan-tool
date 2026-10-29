import { SchedulesView } from "@/components/schedules/schedules-view";
import { PageHeader } from "@/components/shared/page-header";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Schedules & Exports",
};

export default function SchedulesPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fixture Schedules & Quantities"
        description="Automated schedules of record, load calculations and automation quantities calculated directly from placed luminaires."
      />
      <SchedulesView />
    </div>
  );
}
