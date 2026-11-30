export default function Skeleton({ label = 'Loading your workspace…', cards = 3 }) {
  return (
    <div className="workspace-skeleton" role="status" aria-busy="true" aria-label={label}>
      <span className="skeleton-label">{label}</span>
      <div className="skeleton-metrics" aria-hidden="true">
        {Array.from({ length: cards }, (_, index) => (
          <div className="skeleton-card" key={index}>
            <span className="skeleton-bar skeleton-short" />
            <span className="skeleton-bar skeleton-value" />
            <span className="skeleton-bar" />
          </div>
        ))}
      </div>
      <div className="skeleton-card skeleton-list" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <span className="skeleton-bar" key={index} />
        ))}
      </div>
    </div>
  )
}
