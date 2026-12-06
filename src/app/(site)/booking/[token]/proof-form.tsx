"use client";

import { useState } from "react";

type Labels = {
  proofTitle: string; amountSent: string; sentAt: string; txn: string; txnPh: string; sender: string; senderPh: string; from: string;
  choose: string; other: string; screenshot: string; screenshotHint: string; optional2: string; nidTitle: string; nidHint: string;
  sendProof: string; pauseNote: string; sending: string; needScreenshot: string; tooBig: string;
};

const BANKS = ["BRAC Bank", "Dutch-Bangla Bank", "City Bank", "Islami Bank", "Sonali Bank", "Eastern Bank", "bKash (to bank)", "Nagad (to bank)"];
const LIMIT = 4_000_000; // stay under the hosting upload limit (about 4.5 MB per request)

/** Photos are made smaller on the phone before upload (also removes location data). PDFs go as they are. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

export function ProofForm({ action, t, amountNow }: { action: (f: FormData) => Promise<void>; t: Labels; amountNow: number }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [shot, setShot] = useState("");
  const [nids, setNids] = useState(0);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const f = new FormData(e.currentTarget);
    const file = f.get("file") as File | null;
    if (!file || file.size === 0) { setErr(t.needScreenshot); return; }
    setBusy(true);
    try {
      const out = new FormData();
      for (const [k, v] of f.entries()) if (k !== "file" && k !== "nids") out.append(k, v);
      const small = await shrink(file);
      out.set("file", small);
      let total = small.size;
      for (const n of (f.getAll("nids") as File[]).filter((x) => x.size > 0).slice(0, 6)) {
        const s = await shrink(n);
        total += s.size;
        out.append("nids", s);
      }
      if (total > LIMIT) { setErr(t.tooBig); setBusy(false); return; }
      await action(out); // the server moves on to the thank-you page
    } catch {
      setBusy(false);
    }
  }

  const input = "input h-12 text-base";
  return (
    <form id="proof" onSubmit={onSubmit} aria-labelledby="up-h" className="flex flex-col gap-3.5 rounded-3xl border-2 border-pine bg-white p-4 md:p-5">
      <h2 id="up-h" className="text-[19px] font-semibold">{t.proofTitle}</h2>
      <div className="absolute left-[-9999px]" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <label className="label">{t.amountSent}<input name="amount" required inputMode="numeric" defaultValue={amountNow || ""} className={input} /></label>

      <label className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border-2 border-dashed p-4 ${shot ? "border-pine bg-[#EAF3F0]" : "border-[#9DB9B4] bg-lake-faint"}`}>
        <span className="text-[15px] font-semibold text-pine">{t.screenshot} *</span>
        <span className="text-xs text-ink-2">{t.screenshotHint}</span>
        <input type="file" name="file" required accept="image/*,application/pdf" onChange={(e) => setShot(e.target.files?.[0]?.name ?? "")} className="mt-1 w-full text-sm" />
        {shot && <span className="text-xs font-semibold text-pine">✓ {shot}</span>}
      </label>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label className="label">{t.txn} <span className="-mt-1 font-normal text-ink-muted">({t.optional2})</span><input name="txnId" placeholder={t.txnPh} className={input} /></label>
        <label className="label">{t.sentAt} <span className="-mt-1 font-normal text-ink-muted">({t.optional2})</span><input name="transferAt" type="datetime-local" className={input} /></label>
        <label className="label">{t.sender} <span className="-mt-1 font-normal text-ink-muted">({t.optional2})</span><input name="sender" placeholder={t.senderPh} className={input} /></label>
        <label className="label">{t.from} <span className="-mt-1 font-normal text-ink-muted">({t.optional2})</span>
          <select name="bank" className={input} defaultValue="">
            <option value="">{t.choose}</option>
            {BANKS.map((x) => <option key={x}>{x}</option>)}
            <option>{t.other}</option>
          </select>
        </label>
      </div>

      <label className="flex cursor-pointer flex-col gap-1.5 rounded-2xl border border-dune-rule bg-mist p-4">
        <span className="text-[15px] font-semibold">{t.nidTitle} <span className="font-normal text-ink-muted">({t.optional2})</span></span>
        <span className="text-xs leading-[18px] text-ink-2">{t.nidHint}</span>
        <input type="file" name="nids" multiple accept="image/*,application/pdf" onChange={(e) => setNids(e.target.files?.length ?? 0)} className="mt-1 w-full text-sm" />
        {nids > 0 && <span className="text-xs font-semibold text-pine">✓ {nids}</span>}
      </label>

      {err && <p role="alert" className="rounded-xl bg-rose-soft px-3.5 py-2.5 text-sm text-rose-ink">{err}</p>}
      <button disabled={busy} className="flex h-14 w-full items-center justify-center rounded-2xl bg-pine text-[17px] font-semibold text-white shadow-[0_8px_20px_rgba(15,59,54,0.25)] hover:bg-pine-2 disabled:opacity-60">
        {busy ? t.sending : t.sendProof}
      </button>
      <p className="text-center text-xs text-ink-muted">{t.pauseNote}</p>
    </form>
  );
}
