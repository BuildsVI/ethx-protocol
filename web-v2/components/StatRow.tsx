export function StatRow({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-px overflow-hidden rounded-xl bg-white/[0.06]">
      {items.map((it, i) => (
        <div key={i} className="bg-ink-800 px-card-x py-5">
          <dt className="label">{it.label}</dt>
          <dd className="mt-1.5 text-metric font-display tabular text-ink-100">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
