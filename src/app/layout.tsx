import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";
import { MotionProvider } from "@/components/providers/motion-provider";
import { AuthProvider } from "@/lib/supabase/auth-context";
import { AutoMigrationProvider } from "@/lib/supabase/auto-migration-context";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Lighting Layout Tool",
    template: "%s · Lighting Layout Tool",
  },
  description:
    "Plan, schedule and export professional lighting layouts from a single workspace.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
    >
      <body className="flex min-h-full flex-col">
        <MotionProvider>
          <AuthProvider>
            <AutoMigrationProvider>
              <AppShell>{children}</AppShell>
            </AutoMigrationProvider>
          </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
