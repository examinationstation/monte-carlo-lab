import { LoaderCircle } from 'lucide-react'
import { useRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'
import { useMagnetic } from './motion/Magnetic'
import { useRipple } from './motion/Ripple'
import { Tooltip } from './Tooltip'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  icon?: LucideIcon
  /** Shows a spinner and disables the button. */
  loading?: boolean
}

const VARIANT: Record<ButtonVariant, string> = { primary: 'btn-primary', secondary: '', ghost: 'btn-ghost', danger: 'btn-danger' }

/**
 * Text button. `type` defaults to "button" (set type="submit" for a form's primary action).
 * Every button ripples on press; primary buttons are also magnetic (6 px pull, mouse only, off under reduced motion).
 */
export function Button({ variant = 'secondary', size = 'md', icon, loading, disabled, className = '', children, type = 'button', onPointerDown, ...rest }: ButtonProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const ripple = useRipple()
  useMagnetic(ref, variant === 'primary' && !disabled && !loading)
  return (
    <button
      ref={ref}
      type={type}
      onPointerDown={(e: ReactPointerEvent<HTMLButtonElement>) => {
        ripple(e)
        onPointerDown?.(e)
      }}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`btn ${VARIANT[variant]} ${size === 'sm' ? 'btn-sm' : ''} ${className}`}
      {...rest}
    >
      {loading ? <Icon icon={LoaderCircle} size={16} className="animate-spin" /> : icon ? <Icon icon={icon} size={16} /> : null}
      {children}
    </button>
  )
}

/** Icon-only button. `label` is required: it becomes the aria-label AND the tooltip. */
export function IconButton({
  icon, label, variant = 'ghost', size = 'md', tooltip = true, tip, children, className = '', onPointerDown, ...rest
}: Omit<ButtonProps, 'children' | 'loading'> & { icon: LucideIcon; label: string; tooltip?: boolean; /** Tooltip text when it should differ from the label. */ tip?: ReactNode; children?: ReactNode }) {
  const ripple = useRipple()
  const b = (
    <button type="button" aria-label={label} onPointerDown={(e) => { ripple(e); onPointerDown?.(e) }} className={`btn btn-icon ${VARIANT[variant]} ${size === 'sm' ? 'btn-sm' : ''} ${className}`} {...rest}>
      <Icon icon={icon} size={size === 'sm' ? 16 : 18} />
      {children}
    </button>
  )
  return tooltip ? <Tooltip content={tip ?? label}>{b}</Tooltip> : b
}

/**
 * A link that looks and behaves like a Button: `.btn` styling, click ripple and (primary) the 6 px magnetic pull.
 * Use it for navigation (`href="#/simulate"`); use Button for actions.
 */
export function ButtonLink({
  variant = 'secondary', size = 'md', icon, className = '', children, onPointerDown, ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> & { variant?: ButtonVariant; size?: 'md' | 'sm'; icon?: LucideIcon; children: ReactNode }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const ripple = useRipple()
  useMagnetic(ref, variant === 'primary')
  return (
    <a
      ref={ref}
      onPointerDown={(e) => {
        ripple(e)
        onPointerDown?.(e)
      }}
      className={`btn ${VARIANT[variant]} ${size === 'sm' ? 'btn-sm' : ''} no-underline ${className}`}
      {...rest}
    >
      {icon ? <Icon icon={icon} size={16} /> : null}
      {children}
    </a>
  )
}
