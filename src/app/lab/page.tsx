import type { Metadata } from "next";
import { Suspense } from "react";
import { Workbench } from "@/components/workbench";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Workbench · Loupe" };

export default function LabPage() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-dvh place-items-center">
          <div className="text-center">
            <Wordmark className="text-3xl" />
            <p className="mt-2 text-sm text-graphite">Opening the workbench…</p>
          </div>
        </div>
      }
    >
      <Workbench />
    </Suspense>
  );
}
