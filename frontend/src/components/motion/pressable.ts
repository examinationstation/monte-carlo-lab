/**
 * The press feel for buttons and chips: `.pressable` scales to 0.98 on :active and releases with the spring ease
 * (theme.css). It is a hook so that a later change can switch it off in one place.
 */
export function usePressable(): { className: string } {
  return { className: 'pressable' }
}
