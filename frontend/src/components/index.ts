// Shared UI kit (Wave 13 "Plain Ledger"). See docs/design-system.md section 7 and docs/plans/ui_wave13_brief.md.
export { Skeleton, EmptyState, ErrorState, ProgressBar, JobProgress, Notice } from './Feedback'
export type { EmptyAction, JobProgressProps } from './Feedback'
export { Segmented, Tabs, NumberField, Field, TextField, SelectField, CheckField, Switch, type SegmentedOption, type TabOption } from './Inputs'
export { SliderField, type SliderFieldProps } from './Slider'
export { WarningList } from './Display'
export { Card, type CardProps } from './Card'
export { TableCard, LedgerTable, type TableCardProps, type LedgerRow } from './TableCard'
export { ToastHost, toast } from './Toast'
export { JumpMenu } from './JumpMenu'
export { useCurrentViewId, ViewIdContext } from './viewContext'
export { useChartGallery, useTableGallery, type GalleryOriginProps } from './galleryCapture'
export { StatCard, StatGrid, type StatCardProps } from './StatCard'
export { ChartTooltip, type ChartTooltipProps, type ChartTooltipRow } from './ChartTooltip'
export { PageHeader, ControlCard, FormSection } from './Cards'
export { ChartCard, type ChartCardProps } from './ChartCard'
export { Badge, SampleBadge, Chip, TONE_CLASS, TONE_TEXT, type Tone } from './Badge'
export { Button, ButtonLink, IconButton, type ButtonProps, type ButtonVariant } from './Button'
export { buttonClass, FOCUS, POPOVER, KBD } from './styles'
export { Tooltip, InfoTip } from './Tooltip'
export { Dialog } from './Dialog'
export { SymbolPicker, POPULAR_SYMBOLS, GLOBAL_SYMBOL_ID } from './SymbolPicker'
export { ThemeToggle } from './ThemeToggle'
export { CommandPalette, matchScore, type PaletteItem } from './CommandPalette'
export { ShortcutHelp, SHORTCUTS } from './ShortcutHelp'
export { TopBar, MENU_GROUPS, HOVER_OPEN_MS, activeNavItem, type TopBarProps } from './TopBar'
export { Brand } from './Brand'
export { Icon, KIND_ICON, STATUS_ICON, type LucideIcon } from './icons'
export { useMediaQuery, useReducedMotion, useIsMobile, useIsCompactNav, useCountUp, setCountUpInTest, useElapsedSeconds, useEscape, useExit, exitDurationMs, formatDuration } from './hooks'
export { ApiHealth } from './ApiHealth'
export {
  Reveal, RevealGroup, Section, SectionScope, useSections, Advanced, type SectionProps, type AdvancedProps,
} from './motion'
export {
  MOTION, EASE, easeCss, useMotionPrefs, setMotionInTest, motionEnabledNow, CountUp, type CountUpProps, useAnimatedNumber, type AnimatedNumberOptions,
  Stagger, StaggerItem, type StaggerProps, type StaggerItemProps, SkeletonFan, SkeletonStat, SkeletonText, type SkeletonFanProps, type SkeletonStatProps,
  type SkeletonTextProps, ViewSwap, type ViewSwapProps, withViewTransition, type ViewTransitionOptions, usePressable,
} from './motion'
