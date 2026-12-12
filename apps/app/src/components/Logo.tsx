import Image from "next/image";

/**
 * TallyVis V2 Phase 4 (2026-12) — the official TallyVis wordmark, ported
 * into apps/app (see `apps/web/src/components/Logo.tsx`'s own comment —
 * that Phase 2.1 component deliberately left apps/app's text-based
 * "Tallyvis" + dot wordmarks untouched, flagged as this app's own later
 * phase). Same asset (`public/brand/tallyvis-logo-transparent.png`,
 * copied unmodified from apps/web), same intrinsic-dimensions-plus-
 * className sizing pattern.
 *
 * This is TallyVis's OWN first-party mark — never used for a tenant's
 * own branding (a business's `logoUrl`/`brandColor`), which stays exactly
 * as it already was, and never rendered where the `removesTallyvisBranding`
 * entitlement (`PoweredByTallyvis` in `StepShell.tsx`) already hides it.
 */
export interface LogoProps {
  className?: string;
  priority?: boolean;
}

export function Logo({ className = "h-7 w-auto", priority = false }: LogoProps) {
  return (
    <Image
      src="/brand/tallyvis-logo-transparent.png"
      alt="Tallyvis"
      width={872}
      height={314}
      className={className}
      priority={priority}
    />
  );
}
