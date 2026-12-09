// Class recipes shared by the kit (Wave 13 "Plain Ledger"). Tokens only: no colour literals, no gradients, no shadows on cards.
// Tailwind sees these strings because they live in a source file. Motion uses the --dur-* and --ease-* tokens.

/** Keyboard focus ring (design-system section 10). */
export const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** Colour changes only: no translate, no scale. */
export const MOTION = 'transition-colors duration-(--dur-fast) ease-(--ease-out)'

/**
 * Press feel for buttons, chips and segmented options: `.pressable` (theme.css) scales to 0.98 on :active and springs back.
 * It carries its own transitions, so do not combine it with a transition-* utility on the same element.
 */
export const PRESS = 'pressable'

/** 44 px hit area on coarse pointers (touch), defined in theme.css. */
export const TOUCH_HIT = 'touch-hit'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

const BTN_BASE = `inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border text-sm font-medium no-underline ${PRESS} ${TOUCH_HIT} ${FOCUS} disabled:cursor-not-allowed disabled:opacity-45`

const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-hover',
  secondary: 'border-control bg-surface text-ink hover:bg-surface-2',
  ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'border-transparent bg-transparent text-loss hover:bg-loss-soft',
}

const BTN_SIZE: Record<ButtonSize, string> = { sm: 'h-8 px-3', md: 'h-9 px-4', lg: 'h-10 px-4' }
const BTN_ICON_SIZE: Record<ButtonSize, string> = { sm: 'size-8 p-0', md: 'size-9 p-0', lg: 'size-10 p-0' }

/** The class string of a button (also used by links that look like buttons). */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', iconOnly = false): string {
  return `${BTN_BASE} ${BTN_VARIANT[variant]} ${iconOnly ? BTN_ICON_SIZE[size] : BTN_SIZE[size]}`
}

/** Floating layers (menus, popovers, dialogs): the only place a shadow is allowed. */
export const POPOVER = 'rounded-lg border border-line bg-surface shadow-(--shadow-pop)'

/** Keyboard key cap (shortcut help, palette hints). */
export const KBD = 'num items-center rounded-sm border border-line bg-surface-2 px-2 text-xs font-medium text-ink-2'

/** Menu or list row. */
export const MENU_ITEM = `flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 py-2 text-left text-sm text-ink ${MOTION} hover:bg-surface-2 focus-visible:bg-surface-2 ${FOCUS}`

/** Page content width, shared by the top bar, the main column and the snapshot banner. */
export const PAGE_MAX = 'max-w-[1440px]'

/** Recessed panel (a surface-2 well inside a card). */
export const INSET = 'rounded-md border border-line bg-surface-2'

/** A floating layer that is not a menu (toast, dialog panel): surface, border, popover shadow. */
export const SURFACE = 'rounded-lg border border-line bg-surface shadow-(--shadow-pop)'
