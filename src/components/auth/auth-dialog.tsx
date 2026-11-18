"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/supabase/auth-context";
import {
  CloudIcon,
  Loader2Icon,
  LockIcon,
  MailIcon,
  UserIcon,
  AlertCircleIcon,
  CheckCircle2Icon,
} from "lucide-react";

export interface AuthDialogProps {
  trigger?: React.ReactNode;
  defaultMode?: "signin" | "signup";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AuthDialog({
  trigger,
  defaultMode = "signin",
  open: controlledOpen,
  onOpenChange: setControlledOpen,
}: AuthDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = isControlled ? setControlledOpen! : setUncontrolledOpen;

  const [mode, setMode] = React.useState<"signin" | "signup">(defaultMode);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const { signInWithPassword, signUpWithPassword, isCloudConfigured } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email || !password) {
      setErrorMsg("Please provide both email and password.");
      return;
    }

    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters long.");
      return;
    }

    setIsLoading(true);
    try {
      if (mode === "signin") {
        const { error } = await signInWithPassword(email, password);
        if (error) {
          setErrorMsg(error.message);
        } else {
          setSuccessMsg("Signed in successfully!");
          setTimeout(() => setOpen(false), 800);
        }
      } else {
        const { error } = await signUpWithPassword(email, password, fullName);
        if (error) {
          setErrorMsg(error.message);
        } else {
          setSuccessMsg("Account created! Check your email for confirmation if required.");
          setTimeout(() => setOpen(false), 1200);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-amber-500/10 p-2 text-amber-600">
              <CloudIcon className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                {mode === "signin" ? "Sign In to Lighting Layout Tool" : "Create Cloud Account"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {mode === "signin"
                  ? "Access your lighting plans, drawings, and schedules from any device."
                  : "Sync and backup your architectural projects to Supabase Cloud."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {!isCloudConfigured && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Supabase is running in Local Mode</p>
            <p className="mt-1 text-[11px] text-amber-800">
              Set <code className="rounded bg-amber-200/60 px-1 py-0.5">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code className="rounded bg-amber-200/60 px-1 py-0.5">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
              <code className="rounded bg-amber-200/60 px-1 py-0.5">.env.local</code> to connect your live Supabase cloud project.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-2">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertCircleIcon className="size-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-2.5 text-xs text-emerald-800">
              <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === "signup" && (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium">Full Name</Label>
              <div className="relative">
                <UserIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Architect / Lighting Designer"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="pl-9 text-xs"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Email Address</Label>
            <div className="relative">
              <MailIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="email"
                required
                placeholder="designer@studio.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium">Password</Label>
            <div className="relative">
              <LockIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="password"
                required
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={isLoading || !isCloudConfigured}
            className="mt-2 w-full gap-2"
          >
            {isLoading && <Loader2Icon className="size-4 animate-spin" />}
            {mode === "signin" ? "Sign In" : "Create Account"}
          </Button>

          <div className="text-center text-xs text-muted-foreground">
            {mode === "signin" ? (
              <span>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setErrorMsg(null);
                  }}
                  className="font-medium text-amber-600 hover:underline"
                >
                  Create one now
                </button>
              </span>
            ) : (
              <span>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setErrorMsg(null);
                  }}
                  className="font-medium text-amber-600 hover:underline"
                >
                  Sign in
                </button>
              </span>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
