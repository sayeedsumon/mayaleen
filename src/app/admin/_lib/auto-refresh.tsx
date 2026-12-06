"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-loads the page's data every `seconds` while the tab is visible (kitchen screen, notifications). */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
