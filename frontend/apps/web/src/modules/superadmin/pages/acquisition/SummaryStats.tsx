/** Os números do "Resumo do período" da Aquisição, em linha; a mesma peça no Orvya e no ODSign. */
export function SummaryStats({ items }: { items: (readonly [label: string, value: string])[] }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-border pt-5 sm:grid-cols-4 xl:grid-cols-8">
      {items.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="m-0 font-heading text-xl font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
