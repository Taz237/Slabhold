/**
 * The light on a tilting card (lib/ui/card-tilt.ts): one soft white band with a
 * faint violet edge, clipped to the card's corners. Clear until the card turns.
 * `className` is the card's own corner radius.
 */
export function CardSheen({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <span data-card-sheen="" className="card-sheen absolute inset-y-0 -inset-x-1/2 opacity-0" />
    </span>
  );
}
