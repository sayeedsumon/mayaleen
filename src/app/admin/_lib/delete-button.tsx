import { deleteAction } from "../_actions/admin";

/**
 * Super Admin delete control. Opens a small confirm box (no JavaScript needed): a tick box and an
 * optional reason. `back` is where errors show; `after` is where to go once deleted.
 */
export function DeleteButton({ entity, id, what, back, after, small = false }: {
  entity: string; id: string; what: string; back: string; after?: string; small?: boolean;
}) {
  return (
    <details className="relative inline-block">
      <summary className={`btn-danger cursor-pointer list-none [&::-webkit-details-marker]:hidden ${small ? "btn-sm" : ""}`}>Delete</summary>
      <form action={deleteAction} className="absolute right-0 z-30 mt-2 flex w-[min(86vw,320px)] flex-col gap-2.5 rounded-xl border border-line bg-white p-3.5 text-left shadow-lg">
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="back" value={back} />
        {after && <input type="hidden" name="after" value={after} />}
        <div className="text-sm font-semibold text-ink">Delete {what}?</div>
        <p className="text-xs text-ink-2">It is removed for good. A full copy is kept in Settings › Deleted items, and the change log records that you did it.</p>
        <label className="label text-xs">Reason (optional)<input name="reason" maxLength={300} className="input" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required className="h-[18px] w-[18px] accent-lake" />Yes, delete it</label>
        <button className="btn-danger">Delete</button>
      </form>
    </details>
  );
}
