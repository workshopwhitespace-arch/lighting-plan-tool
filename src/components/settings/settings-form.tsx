"use client";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSettings } from "@/hooks/use-settings";
import { CheckIcon } from "lucide-react";
import * as React from "react";

function Field({
  htmlFor,
  label,
  hint,
  children,
}: {
  htmlFor?: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function SettingsForm() {
  const { settings, isLoaded, isDirty, update, save, reset } = useSettings();
  const [showSaved, setShowSaved] = React.useState(false);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  function announceSaved() {
    setShowSaved(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setShowSaved(false), 2500);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="gap-4 ring-border">
          <CardHeader>
            <CardTitle>Workspace</CardTitle>
            <CardDescription>
              Identity and measurement defaults for new projects.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field htmlFor="workspace-name" label="Workspace name">
              <Input
                id="workspace-name"
                value={settings.workspaceName}
                disabled={!isLoaded}
                onChange={(event) => update({ workspaceName: event.target.value })}
                placeholder="My workspace"
              />
            </Field>
            <Field
              label="Measurement units"
              hint="Applied to dimensions and calculated values."
            >
              <Select
                value={settings.units}
                disabled={!isLoaded}
                onValueChange={(value) =>
                  update({ units: value as "metric" | "imperial" })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="metric">Metric (m, lx)</SelectItem>
                  <SelectItem value="imperial">Imperial (ft, fc)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field
              htmlFor="lux-target"
              label="Default illuminance target"
              hint={`In ${settings.units === "metric" ? "lux (lx)" : "foot-candles (fc)"} — prefilled on new plans.`}
            >
              <Input
                id="lux-target"
                value={settings.luxTarget}
                disabled={!isLoaded}
                inputMode="numeric"
                onChange={(event) => update({ luxTarget: event.target.value })}
                placeholder="300"
              />
            </Field>
          </CardContent>
        </Card>

        <Card className="gap-4 ring-border">
          <CardHeader>
            <CardTitle>Design defaults</CardTitle>
            <CardDescription>
              Electrical and drawing defaults used by the plan editor.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field
              label="Default supply voltage"
              hint="Applied to new fixture circuits."
            >
              <Select
                value={settings.defaultVoltage}
                disabled={!isLoaded}
                onValueChange={(value) =>
                  update({ defaultVoltage: value as "120V" | "230V" | "24V" })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="120V">120 V</SelectItem>
                  <SelectItem value="230V">230 V</SelectItem>
                  <SelectItem value="24V">24 V (ELV)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Default paper size">
              <Select
                value={settings.paperSize}
                disabled={!isLoaded}
                onValueChange={(value) =>
                  update({ paperSize: value as "A3" | "A1" | "Letter" })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="A3">A3</SelectItem>
                  <SelectItem value="A1">A1</SelectItem>
                  <SelectItem value="Letter">Letter</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Orientation">
                <Select
                  value={settings.orientation}
                  disabled={!isLoaded}
                  onValueChange={(value) =>
                    update({
                      orientation: value as "landscape" | "portrait",
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="landscape">Landscape</SelectItem>
                    <SelectItem value="portrait">Portrait</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field htmlFor="plan-scale" label="Default scale">
                <Input
                  id="plan-scale"
                  value={settings.planScale}
                  disabled={!isLoaded}
                  onChange={(event) => update({ planScale: event.target.value })}
                  placeholder="1:100"
                />
              </Field>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          className="h-8"
          onClick={() => {
            save();
            announceSaved();
          }}
          disabled={!isDirty}
        >
          Save changes
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          onClick={() => {
            reset();
            announceSaved();
          }}
          disabled={!isLoaded}
        >
          Reset to defaults
        </Button>
        {showSaved ? (
          <span className="flex items-center gap-1.5 text-xs text-emerald-600">
            <CheckIcon className="size-3.5" aria-hidden />
            Settings saved in this browser
          </span>
        ) : isDirty ? (
          <span className="text-xs text-muted-foreground">Unsaved changes</span>
        ) : null}
      </div>
    </div>
  );
}
