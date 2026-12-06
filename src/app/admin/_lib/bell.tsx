"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readNotificationsAction } from "../_actions/kitchen";

type Item = { id: string; title: string; body: string; link: string | null; read: boolean; at: string };

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

/** Notification bell: unread count, latest items, checks every 30 seconds. */
export function Bell({ initialUnread }: { initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/admin/notifications/feed", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as { unread: number; items: Item[] };
      setUnread(d.unread);
      setItems(d.items);
    } catch { /* offline: try again next time */ }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => { setOpen((v) => !v); if (!open) load(); }} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-field bg-white text-ink hover:bg-ground">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-ink px-1 text-[11px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 flex w-[min(92vw,360px)] flex-col rounded-2xl border border-line bg-white shadow-xl md:left-0 md:right-auto">
          <div className="flex items-center justify-between border-b border-hair px-4 py-3">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && (
              <form action={readNotificationsAction}><input type="hidden" name="back" value={typeof window === "undefined" ? "/admin" : window.location.pathname + window.location.search} />
                <button className="text-xs font-semibold text-lake underline">Mark all read</button></form>
            )}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-muted">Nothing yet.</li>}
            {items.map((n) => (
              <li key={n.id} className={`border-b border-hair ${n.read ? "" : "bg-lake-faint"}`}>
                <a href={n.link ?? "/admin/notifications"} className="block px-4 py-3 text-ink no-underline hover:bg-ground hover:text-ink">
                  <div className="flex items-start gap-2">
                    {!n.read && <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-lake" />}
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold leading-[18px]">{n.title}</div>
                      {n.body && <div className="mt-0.5 line-clamp-2 text-xs text-ink-2">{n.body}</div>}
                      <div className="mt-1 text-[11px] text-ink-muted">{ago(n.at)}</div>
                    </div>
                  </div>
                </a>
              </li>
            ))}
          </ul>
          <a href="/admin/notifications" className="px-4 py-3 text-center text-sm font-semibold">See all notifications</a>
        </div>
      )}
    </div>
  );
}
