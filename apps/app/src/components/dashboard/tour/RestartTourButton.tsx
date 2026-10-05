"use client";

import { useRouter } from "next/navigation";
import { buttonVariants } from "@tallyvis/ui";
import { useDashboardTour } from "./DashboardTourProvider";

/**
 * Settings' "obvious way to restart the tour later" (see the UX brief).
 * Jumps to `/dashboard` first — the tour's first step lives there, and
 * starting it from elsewhere would otherwise force an extra silent
 * navigation before the first card can appear.
 */
export function RestartTourButton() {
  const router = useRouter();
  const { restartTour } = useDashboardTour();

  return (
    <button
      type="button"
      onClick={() => {
        router.push("/dashboard");
        restartTour();
      }}
      className={buttonVariants({ variant: "outline", className: "self-start" })}
    >
      Take dashboard tour
    </button>
  );
}
