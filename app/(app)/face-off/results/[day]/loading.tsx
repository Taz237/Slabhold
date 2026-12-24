/** The results page's own shape, so nothing moves when the day lands. */
export default function FaceOffResultsLoading() {
  return (
    <div aria-busy="true" aria-label="Loading results" className="mx-auto max-w-2xl">
      <div className="-mt-2 h-11" />
      <div className="skeleton-shimmer mt-1 h-8 w-56 rounded-lg" />
      <div className="skeleton-shimmer mt-2 h-5 w-36 rounded" />
      <div className="skeleton-shimmer mt-5 h-[12.8rem] rounded-2xl" />
      <div className="mt-6 space-y-4">
        {[0, 1, 2].map((row) => (
          <div key={row} className="skeleton-shimmer h-[4.5rem] rounded-xl" />
        ))}
      </div>
    </div>
  );
}
