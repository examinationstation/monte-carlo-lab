import type { HTMLAttributes, ReactNode } from 'react'

export interface TiltProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode
  /** Ignored. */
  max?: number
}

/** Inert since Wave 13 (no pointer following effects): a plain div. Deleted in 13c. */
export function Tilt({ children, max: _max, ...rest }: TiltProps) {
  return <div {...rest}>{children}</div>
}
