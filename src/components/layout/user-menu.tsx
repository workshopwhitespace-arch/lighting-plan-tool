"use client";

import * as React from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ChevronDownIcon,
  CloudIcon,
  CloudUploadIcon,
  FolderKanbanIcon,
  LogInIcon,
  LogOutIcon,
  SettingsIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/supabase/auth-context";
import { AuthDialog } from "@/components/auth/auth-dialog";

export function UserMenu() {
  const router = useRouter();
  const { user, signOut, isCloudConfigured } = useAuth();
  const [authDialogOpen, setAuthDialogOpen] = React.useState(false);

  const initial = user?.email
    ? user.email.charAt(0).toUpperCase()
    : "G";
  const displayName =
    user?.user_metadata?.full_name ||
    (user?.email ? user.email.split("@")[0] : "Guest");

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="gap-1.5 pr-1.5">
            <Avatar className="size-6">
              <AvatarFallback
                className={`text-xs font-semibold ${
                  user
                    ? "bg-amber-600 text-white"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                {initial}
              </AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium md:inline">
              {displayName}
            </span>
            {user && (
              <span
                className="size-1.5 rounded-full bg-emerald-500"
                title="Cloud Connected"
              />
            )}
            <ChevronDownIcon
              className="hidden size-3.5 text-muted-foreground md:inline"
              aria-hidden
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            <span className="block text-sm font-medium text-foreground">
              {displayName}
            </span>
            <span className="block text-xs font-normal text-muted-foreground">
              {user ? (
                <span className="flex items-center gap-1.5 text-emerald-600">
                  <CloudIcon className="size-3" />
                  {user.email}
                </span>
              ) : isCloudConfigured ? (
                "Local workspace · Sign in to sync"
              ) : (
                "Local workspace · stored in this browser"
              )}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          {!user ? (
            <DropdownMenuItem onSelect={() => setAuthDialogOpen(true)}>
              <LogInIcon className="mr-2 size-4 text-amber-600" aria-hidden />
              <span>Sign in to Supabase Cloud</span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => router.push("/settings")}>
              <CloudUploadIcon className="mr-2 size-4 text-amber-600" aria-hidden />
              <span>Cloud Sync & Migration</span>
            </DropdownMenuItem>
          )}

          <DropdownMenuItem onSelect={() => router.push("/projects")}>
            <FolderKanbanIcon className="mr-2 size-4" aria-hidden />
            Projects
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push("/settings")}>
            <SettingsIcon className="mr-2 size-4" aria-hidden />
            Settings
          </DropdownMenuItem>

          {user && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => signOut()}
                className="text-destructive focus:text-destructive"
              >
                <LogOutIcon className="mr-2 size-4" aria-hidden />
                Sign Out
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AuthDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
      />
    </>
  );
}
