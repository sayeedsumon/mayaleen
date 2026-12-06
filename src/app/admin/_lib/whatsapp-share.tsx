"use client";

import { useState } from "react";

/** Opens WhatsApp with `text` ready to send: to a number typed here, or let WhatsApp ask for the contact. */
export function WhatsAppShare({ text, label = "Send on WhatsApp" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [num, setNum] = useState("");
  const digits = num.replace(/\D/g, "");
  const to = digits ? (digits.startsWith("880") ? digits : digits.startsWith("0") ? `88${digits}` : digits) : "";
  const href = `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="btn-ghost btn-sm">{label}</button>;
  return (
    <div className="flex w-full flex-col gap-2 rounded-xl border border-line bg-white p-3">
      <label className="label text-xs">WhatsApp number (optional — leave empty to pick a contact)
        <input value={num} onChange={(e) => setNum(e.target.value)} inputMode="tel" placeholder="01XXXXXXXXX" className="input" />
      </label>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-sand p-2.5 text-xs text-ink-2">{text}</pre>
      <div className="flex gap-2">
        <a href={href} target="_blank" rel="noreferrer" className="btn btn-sm">Open WhatsApp</a>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">Close</button>
      </div>
    </div>
  );
}
