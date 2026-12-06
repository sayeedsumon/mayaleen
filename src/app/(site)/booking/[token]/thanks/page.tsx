import { notFound } from "next/navigation";
import { money, num, tripDate, when } from "@/lib/i18n";
import { plain, rich } from "@/lib/rich";
import { guestBooking } from "@/server/queries";
import { getContent, getLang } from "@/server/site-content";

export const metadata = { title: "Thank you · Mayaleen", robots: { index: false } };

/** Shown after a website booking request (for=request) and after a payment proof (for=payment). */
export default async function ThanksPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ for?: string; amount?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const lang = await getLang();
  const b = await guestBooking(token);
  if (!b) notFound();
  const c = await getContent(lang);
  const payment = sp.for === "payment";
  const display = lang === "bn" ? "font-bnDisplay" : "font-display";
  const amount = Number(sp.amount) || 0;
  const vars = { mobile: b.leadGuest.mobile, amount: money(amount, lang), ref: b.reference };
  const steps = c.list(payment ? "thanksPaymentSteps" : "thanksRequestSteps");
  const wa = c.whatsapp.replace(/[^0-9]/g, "");
  const facts: [string, string][] = [
    [lang === "bn" ? "বুকিং" : "Booking", b.reference],
    [lang === "bn" ? "তারিখ" : "Trip date", tripDate(b.tripDate.toISOString(), lang)],
    [lang === "bn" ? "প্যাকেজ" : "Package", b.type === "FULL_BOAT" ? c.searchFull : `${c.searchShared} · ${b.nights.map((n) => n.cabin.name).join(", ")}`],
    [lang === "bn" ? "অতিথি" : "Guests", num(b.guests.length, lang)],
    ...(payment && amount ? [[lang === "bn" ? "পাঠানো টাকা" : "Amount sent", money(amount, lang)] as [string, string]] : []),
    ...(!payment && b.holdExpiresAt ? [[lang === "bn" ? "কেবিন ধরে রাখা আছে" : "Cabins held until", when(b.holdExpiresAt, lang)] as [string, string]] : []),
  ];

  return (
    <main className="mx-auto flex max-w-[680px] flex-col gap-5 px-4 pb-16 pt-12 md:pt-16">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-pine text-white shadow-[0_10px_30px_rgba(15,59,54,0.25)]">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
        </span>
        <h1 className={`text-[34px] font-light leading-[1.1] tracking-[-0.5px] md:text-[46px] ${display}`}>{rich(payment ? c.thanksPaymentTitle : c.thanksRequestTitle, vars)}</h1>
        <p className="max-w-[520px] text-[16px] leading-[25px] text-ink-2">{plain(payment ? c.thanksPaymentText : c.thanksRequestText, vars)}</p>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-3xl border border-dune-line bg-white p-5 sm:grid-cols-2">
        {facts.map(([k, v]) => <div key={k}><dt className="text-xs font-semibold uppercase tracking-[1px] text-ink-muted">{k}</dt><dd className="mt-0.5 text-[15px] font-semibold">{v}</dd></div>)}
      </dl>

      {steps.length > 0 && (
        <section aria-labelledby="next-h" className="rounded-3xl bg-dune p-5">
          <h2 id="next-h" className="text-[17px] font-semibold">{c.thanksNext}</h2>
          <ol className="mt-3 flex flex-col gap-2.5">
            {steps.map((st, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-[22px]">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-pine text-[13px] font-semibold text-white">{num(i + 1, lang)}</span>
                <span className="pt-0.5">{plain(st.step, vars)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="flex flex-col gap-3">
        <a href={`/booking/${token}`} className="s-btn h-14 text-base">{c.thanksButton}</a>
        <div className="flex flex-wrap justify-center gap-3">
          {c.phone && <a href={`tel:${c.phone}`} className="text-sm font-semibold">{c.navCall} {c.phone}</a>}
          {wa && <a href={`https://wa.me/${wa}`} className="text-sm font-semibold">{c.reachWhatsapp}</a>}
        </div>
        <p className="text-center text-xs leading-[18px] text-ink-muted">{c.thanksSave}</p>
      </div>
    </main>
  );
}
