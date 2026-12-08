import { LoaderCircle } from 'lucide-react'
import type { AnchorHTMLAttributes, ComponentProps, ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'
import { buttonClass, type ButtonSize, type ButtonVariant } from './styles'
import { Tooltip } from './Tooltip'

export type { ButtonVariant }

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: LucideIcon
  /** Shows a spinner and disables the button. */
  loading?: boolean
}

/**
 * Text button. `type` defaults to "button" (set type="submit" for a form's primary action).
 * Wave 13: flat. Press and hover change colour only; nothing moves.
 */
export function Button({ variant = 'secondary', size = 'md', icon, loading, disabled, className = '', children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={`${buttonClass(variant, size)} ${className}`} {...rest}>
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
    <button type="button" aria-label={label} className={`${buttonClass(variant, size, true)} ${className}`} {...rest}>
      <Icon icon={icon} size={size === 'sm' ? 16 : 18} />
      {children}
    </button>
  )
  return tooltip ? <Tooltip content={tip ?? label}>{b}</Tooltip> : b
}

/**
 * A link that looks and behaves like a Button. Use it for navigation (`href="#/simulate"`); use Button for actions.
 */
export function ButtonLink({
  variant = 'secondary', size = 'md', icon, className = '', children, ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> & { variant?: ButtonVariant; size?: ButtonSize; icon?: LucideIcon; children: ReactNode }) {
  return (
    <a className={`${buttonClass(variant, size)} ${className}`} {...rest}>
      {icon ? <Icon icon={icon} size={16} /> : null}
      {children}
    </a>
  )
}
