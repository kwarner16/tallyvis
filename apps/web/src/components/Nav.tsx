"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@tallyvis/ui";
import { Logo } from "./Logo";
import { LOGIN_URL, SIGNUP_URL } from "@/lib/urls";

/**
 * TallyVis V2 Phase 2.1 (final visual refinement, 2026-12) — pure-white
 * nav per the brief's "Section 1" (was obsidian in Phase 2). Now uses the
 * official logo (Logo.tsx) instead of the text "Tallyvis" + decorative
 * dot. Anchor targets updated again: `/#property-scanning` (the
 * now-removed house-scanning section) -> `/#built-in-intelligence` (its
 * replacement) — confirmed via repo-wide search before renaming, same
 * discipline as the prior rename.
 */
const NAV_LINKS = [
  { label: "Product", href: "/#built-in-intelligence" },
  { label: "How It Works", href: "/#live-estimating" },
  { label: "Industries", href: "/#industries" },
  { label: "Pricing", href: "/#pricing" },
  { label: "About", href: "/about" },
];

export function Nav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6 sm:px-8">
        <Link href="/" className="flex items-center" onClick={() => setOpen(false)}>
          <Logo className="h-6 w-auto sm:h-7" priority />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-8 lg:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-ink-soft transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <a
            href={LOGIN_URL}
            className="text-sm font-medium text-ink-soft transition-colors hover:text-ink"
          >
            Log in
          </a>
          <a href={SIGNUP_URL} className={buttonVariants({ variant: "highlight" })}>
            Start free
          </a>
        </div>

        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-ink lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((prev) => !prev)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            className="h-6 w-6"
          >
            {open ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
            )}
          </svg>
        </button>
      </div>

      {open ? (
        <div id="mobile-nav" className="border-t border-line bg-white px-6 pb-6 pt-2 lg:hidden">
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-2 py-3 text-base font-medium text-ink-soft transition-colors hover:bg-paper-alt hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
            <a
              href={LOGIN_URL}
              onClick={() => setOpen(false)}
              className="rounded-lg px-2 py-3 text-base font-medium text-ink-soft transition-colors hover:bg-paper-alt hover:text-ink"
            >
              Log in
            </a>
          </nav>
          <div className="mt-4 flex flex-col gap-3">
            <a
              href={SIGNUP_URL}
              onClick={() => setOpen(false)}
              className={buttonVariants({ variant: "highlight", className: "w-full" })}
            >
              Start free
            </a>
          </div>
        </div>
      ) : null}
    </header>
  );
}
