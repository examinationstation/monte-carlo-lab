/**
 * Gallery styles (Wave 13, "Plain Ledger"): flat cards on the surface token, one hairline border, no blur, no shadow,
 * no glass. Every colour is a theme token, so both themes work. Radii are the token radii (6 px controls, 8 px cards).
 */
export const GALLERY_CSS = `
.gx-root { display: grid; gap: 16px; min-width: 0; }
.gx-counts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.gx-coin { display: inline-flex; align-items: baseline; gap: 6px; padding: 4px 12px; border-radius: var(--radius-md); background: var(--surface-2); border: 1px solid var(--border); color: var(--text-1); }
.gx-coin b { font-size: 1.125rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.gx-coin span { font-size: 0.75rem; color: var(--text-2); }

.gx-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.gx-caption { min-width: 3.5rem; font-size: 0.75rem; font-weight: 500; color: var(--text-2); }
.gx-scroll { max-width: 100%; overflow-x: auto; }
.gx-well { display: flex; align-items: center; gap: 8px; min-width: min(100%, 15rem); flex: 1 1 14rem; color: var(--text-2); }
.gx-well input { flex: 1; min-width: 0; }
.gx-select { width: auto; }

.gx-masonry { column-gap: 16px; columns: 1; }
@media (min-width: 640px) { .gx-masonry { columns: 2; } }
@media (min-width: 1024px) { .gx-masonry { columns: 3; } }
@media (min-width: 1360px) { .gx-masonry { columns: 4; } }

.gx-print { position: relative; display: block; break-inside: avoid; margin: 0 0 16px; padding: 8px 8px 12px; }
.gx-open { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: var(--radius-md); }
.gx-open:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 3px; }
.gx-photo { position: relative; aspect-ratio: 8 / 5; overflow: hidden; border-radius: var(--radius-md); background: var(--surface-2); border: 1px solid var(--border); }
.gx-photo img, .gx-photo svg { display: block; width: 100%; height: 100%; object-fit: cover; }
.gx-mark { position: absolute; left: 8px; top: 8px; z-index: 1; padding: 1px 8px; border-radius: var(--radius-sm); font-size: 0.75rem; font-weight: 600; color: var(--text-1); background: var(--surface); border: 1px solid var(--border-strong); }
.gx-ledger-mini { padding: 8px 8px 6px; display: grid; gap: 0; }
.gx-ledger-mini .gx-lrow { display: grid; grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); gap: 8px; padding: 4px; font-size: 0.75rem; color: var(--text-1); font-variant-numeric: tabular-nums; border-bottom: 1px solid var(--border); }
.gx-ledger-mini .gx-lhead { font-weight: 600; color: var(--text-2); border-bottom: 1px solid var(--border-strong); }
.gx-ledger-mini .gx-lrow > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gx-r { text-align: right; }
.gx-photo.gx-paper { aspect-ratio: auto; display: grid; align-content: start; background: var(--surface); }
.gx-cap { padding: 8px 40px 0 2px; min-height: 2.4rem; }
.gx-cap h3 { margin: 0; font-size: 0.875rem; line-height: 1.3; font-weight: 600; color: var(--text-1); }
.gx-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 4px; font-size: 0.75rem; color: var(--text-2); }
.gx-meta .gx-tk { font-family: var(--font-mono); font-weight: 600; color: var(--text-1); }
.gx-pin { position: absolute; right: 12px; bottom: 10px; z-index: 2; display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: var(--radius-md); cursor: pointer; border: 1px solid var(--border); color: var(--text-1); background: var(--surface); transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out); }
.gx-pin:hover { background: var(--surface-2); border-color: var(--border-strong); }
.gx-pin[aria-pressed='true'] { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
.gx-pin:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.gx-saved { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--text-1); }

.gx-head { display: flex; align-items: flex-start; gap: 12px; padding: 16px 16px 8px 16px; }
.gx-head h2 { margin: 0; font-size: 1rem; line-height: 1.3; font-weight: 600; }
.gx-stage { position: relative; min-height: 280px; margin: 0 16px; border-radius: var(--radius-md); overflow: auto; background: var(--surface); border: 1px solid var(--border); }
.gx-plot { width: calc(100% - 88px); margin: 0 44px; height: clamp(300px, 58vh, 620px); }
@media (max-width: 640px) { .gx-plot { width: calc(100% - 64px); margin: 0 32px; } .gx-ledger-wrap { margin: 0 32px; } .gx-step.gx-prev { left: 0; } .gx-step.gx-next { right: 0; } }
.gx-ledger-wrap { margin: 0 44px; }
.gx-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px 16px; }
.gx-actions .gx-spacer { flex: 1; }
.gx-step { position: absolute; top: 50%; z-index: 3; transform: translateY(-50%); }
.gx-step.gx-prev { left: 6px; }
.gx-step.gx-next { right: 6px; }
.gx-confirm { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 4px 4px 12px; border-radius: var(--radius-md); background: var(--loss-soft); border: 1px solid var(--loss); font-size: 0.875rem; }

.gx-sheet { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
.gx-sheet th { position: sticky; top: 0; z-index: 1; padding: 8px 12px; text-align: left; font-size: 0.75rem; font-weight: 600; color: var(--text-2); background: var(--surface-2); border-bottom: 1px solid var(--border-strong); }
.gx-sheet td { padding: 8px 12px; border-bottom: 1px solid var(--border); }
.gx-sheet th.gx-r, .gx-sheet td.gx-r { text-align: right; }

.gx-skel { height: 200px; margin: 0 0 16px; break-inside: avoid; border-radius: var(--radius-lg); background: var(--surface-2); border: 1px solid var(--border); }
.gx-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`
