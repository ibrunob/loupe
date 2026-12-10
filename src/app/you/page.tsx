import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BlindSpots } from "@/components/blind-spots";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Your blind spots · Loupe" };

export default function YouPage() {
  return (
    <div className="flex-1">
      <header className="border-b border-rule bg-plate">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-3">
          <Link href="/" aria-label="Loupe home">
            <Wordmark />
          </Link>
          <Link href="/lab" className="rounded-md border border-ink px-3 py-1.5 text-sm font-medium">
            Back to the workbench
          </Link>
        </div>
      </header>
      <Suspense fallback={<p className="mx-auto max-w-4xl px-5 py-10 text-graphite">Loading your progress…</p>}>
        <BlindSpots />
      </Suspense>
    </div>
  );
}
