import { LoaderCircle } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'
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

/** Text button. `type` defaults to "button" (set type="submit" for a form's primary action). */
export function Button({ variant = 'secondary', size = 'md', icon, loading, disabled, className = '', children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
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
  icon, label, variant = 'ghost', size = 'md', tooltip = true, tip, children, className = '', ...rest
}: Omit<ButtonProps, 'children' | 'loading'> & { icon: LucideIcon; label: string; tooltip?: boolean; /** Tooltip text when it should differ from the label. */ tip?: ReactNode; children?: ReactNode }) {
  const b = (
    <button type="button" aria-label={label} className={`btn btn-icon ${VARIANT[variant]} ${size === 'sm' ? 'btn-sm' : ''} ${className}`} {...rest}>
      <Icon icon={icon} size={size === 'sm' ? 16 : 18} />
      {children}
    </button>
  )
  return tooltip ? <Tooltip content={tip ?? label}>{b}</Tooltip> : b
}
