import { EmptyState } from './Feedback'

/** Placeholder body of a view whose real implementation lands in Wave 5b. */
export function ViewStub({ title, summary }: { title: string; summary: string }) {
  return (
    <section aria-label={title} className="grid gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <EmptyState title="Coming in Wave 5b" hint={summary} />
    </section>
  )
}
