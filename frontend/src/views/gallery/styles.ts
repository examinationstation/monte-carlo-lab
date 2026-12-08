/**
 * Gallery materials (Wave 11, "Minimal"): the same calm glass as the rest of the app. One 1 px hairline, a faint inner
 * top highlight and soft shadows; no bevel, grain or gloss. One radius family: 16 px plates, 12 px photos and controls,
 * 999 px pills. Every colour is a theme token (Midnight Indigo), with indigo fallbacks, so both themes work.
 */
export const GALLERY_CSS = `
:root, .gx-root { --gx-ink: var(--text, #eef1f7); --gx-dim: var(--text-dim, #a3acbf); --gx-line: var(--border-strong, rgb(255 255 255 / 0.16)); --gx-hair: var(--border, rgb(255 255 255 / 0.08)); --gx-accent: var(--accent, #8b8cff); --gx-surface: var(--surface, #11141f); --gx-glass: var(--glass, rgb(20 24 36 / 0.72)); --gx-edge: var(--glass-inner, rgb(255 255 255 / 0.05)); }
.gx-hero, .gx-bar, .gx-print, .gx-empty, .gx-box { background-color: var(--gx-glass); border: 1px solid var(--gx-hair); box-shadow: inset 0 1px 0 var(--gx-edge), var(--shadow-1, 0 1px 2px rgb(0 0 0 / 0.32), 0 18px 40px -20px rgb(0 0 0 / 0.6)); backdrop-filter: blur(20px) saturate(150%); -webkit-backdrop-filter: blur(20px) saturate(150%); }
.gx-hero { position: relative; overflow: hidden; padding: 28px clamp(20px, 4vw, 40px) 24px; border-radius: 16px; isolation: isolate;
  background-image: linear-gradient(135deg, color-mix(in srgb, var(--accent-1, #8b8cff) 12%, transparent), color-mix(in srgb, var(--accent-2, #b49cff) 7%, transparent) 55%, transparent); }
.gx-title { font-family: var(--font-display, inherit); font-size: clamp(1.75rem, 4vw, 2rem); line-height: 1.1; font-weight: 600; letter-spacing: -0.015em; color: var(--gx-ink); margin: 0; }
.gx-eyebrow { margin: 0 0 6px; font-size: 0.75rem; font-weight: 500; color: var(--gx-accent); }
.gx-note { margin: 14px 0 0; font-size: 0.75rem; color: var(--gx-dim); }
.gx-lede { margin: 8px 0 0; max-width: 36rem; color: var(--gx-dim); font-size: 0.95rem; line-height: 1.5; }
.gx-coins { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.gx-coin { display: inline-flex; align-items: baseline; gap: 6px; padding: 6px 14px; border-radius: 999px; background: var(--hover, rgb(255 255 255 / 0.06)); border: 1px solid var(--gx-hair); color: var(--gx-ink); }
.gx-coin b { font-family: var(--font-display, inherit); font-size: 1.25rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.gx-coin span { font-size: 0.8rem; color: var(--gx-dim); }

.gx-bar { position: relative; margin-top: 20px; padding: 14px clamp(14px, 3vw, 20px) 12px; border-radius: 16px; }
.gx-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gx-row + .gx-row { margin-top: 10px; }
.gx-caption { display: inline-flex; align-items: center; justify-content: center; width: 1.75rem; height: 1.75rem; color: var(--gx-dim); }
.gx-well { display: flex; align-items: center; gap: 8px; min-width: min(100%, 15rem); flex: 1 1 14rem; padding: 0 14px; height: 40px; border-radius: 12px;
  background: var(--field-bg, rgb(8 10 18 / 0.55)); border: 1px solid var(--gx-hair); color: var(--gx-dim); }
.gx-well input { flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--gx-ink); font: inherit; font-size: 0.9rem; }
.gx-well:focus-within { border-color: var(--gx-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--gx-accent) 25%, transparent); }
.gx-select { height: 40px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--gx-hair); background: var(--field-bg, rgb(8 10 18 / 0.55)); color: var(--gx-ink); font: inherit; font-size: 0.9rem; }

.gx-masonry { column-gap: 20px; columns: 1; margin-top: 24px; }
@media (min-width: 640px) { .gx-masonry { columns: 2; } }
@media (min-width: 1024px) { .gx-masonry { columns: 3; } }
@media (min-width: 1360px) { .gx-masonry { columns: 4; } }

.gx-print { position: relative; display: block; break-inside: avoid; margin: 0 0 20px; padding: 10px 10px 12px; border-radius: 16px; transition: transform 180ms ease, box-shadow 200ms ease, border-color 200ms ease; }
.gx-print:active { transform: scale(0.99); }
.gx-print:hover, .gx-print:focus-within { transform: translateY(-2px); border-color: var(--gx-line); box-shadow: inset 0 1px 0 var(--gx-edge), var(--shadow-2, 0 2px 4px rgb(0 0 0 / 0.36), 0 28px 56px -22px rgb(0 0 0 / 0.72)); }
.gx-open { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 12px; }
.gx-open:focus-visible { outline: 2px solid var(--gx-accent); outline-offset: 4px; }
.gx-photo { position: relative; aspect-ratio: 8 / 5; overflow: hidden; border-radius: 12px; background: var(--gx-surface); box-shadow: inset 0 0 0 1px var(--gx-hair); }
.gx-photo img, .gx-photo svg { display: block; width: 100%; height: 100%; object-fit: cover; }
.gx-mark { position: absolute; left: 10px; top: 10px; z-index: 1; padding: 2px 10px; border-radius: 999px; font-size: 0.7rem; font-weight: 700; letter-spacing: 0.08em; color: #fff;
  background: rgb(10 12 20 / 0.55); border: 1px solid rgb(255 255 255 / 0.18); backdrop-filter: blur(6px); }
.gx-ledger-mini { padding: 12px 12px 10px; display: grid; gap: 0; }
.gx-ledger-mini .gx-lrow { display: grid; grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); gap: 8px; padding: 6px 4px; font-size: 0.74rem; color: var(--gx-ink); font-variant-numeric: tabular-nums; border-bottom: 1px solid var(--gx-hair); }
.gx-ledger-mini .gx-lrow:nth-child(even) { background: var(--hover, rgb(255 255 255 / 0.04)); }
.gx-ledger-mini .gx-lhead { font-size: 0.68rem; font-weight: 600; color: var(--gx-dim); border-bottom: 1px solid var(--gx-line); }
.gx-ledger-mini .gx-lrow > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gx-r { text-align: right; }
.gx-photo.gx-paper { aspect-ratio: auto; display: grid; align-content: start; }
.gx-cap { padding: 10px 44px 0 4px; min-height: 2.4rem; }
.gx-cap h3 { margin: 0; font-size: 0.95rem; line-height: 1.3; font-weight: 600; color: var(--gx-ink); }
.gx-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 6px; font-size: 0.78rem; color: var(--gx-dim); }
.gx-meta .gx-tk { font-family: var(--font-mono, monospace); font-weight: 600; color: var(--gx-ink); }
.gx-pin { position: absolute; right: 16px; bottom: 14px; z-index: 2; display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; border: 1px solid var(--gx-hair); color: var(--gx-ink);
  background: var(--gx-glass); backdrop-filter: blur(8px); transition: background 150ms ease, color 150ms ease; }
.gx-pin:active { transform: scale(0.94); }
.gx-pin:hover { background: var(--hover, rgb(255 255 255 / 0.1)); }
.gx-pin[aria-pressed='true'] { background: var(--btn-grad, linear-gradient(135deg, var(--accent-1), var(--accent-2))); color: var(--on-btn, #0a0c12); border-color: transparent; }
.gx-pin:focus-visible { outline: 2px solid var(--gx-accent); outline-offset: 2px; }
.gx-saved { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--gx-ink); }

.gx-scrim { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: clamp(8px, 2vw, 28px); background: rgb(5 7 14 / 0.7); backdrop-filter: blur(10px); }
.gx-box { position: relative; display: flex; flex-direction: column; width: min(1180px, 100%); max-height: 100%; overflow: hidden; border-radius: 16px; background-color: var(--gx-surface); color: var(--gx-ink); box-shadow: inset 0 1px 0 var(--gx-edge), var(--shadow-2, 0 2px 4px rgb(0 0 0 / 0.36), 0 28px 56px -22px rgb(0 0 0 / 0.72)); }
.gx-box.gx-small { width: min(30rem, 100%); padding: 24px; }
.gx-head { display: flex; align-items: flex-start; gap: 12px; padding: 20px 22px 12px 24px; }
.gx-head h2 { margin: 0; font-family: var(--font-display, inherit); font-size: clamp(1.1rem, 2.4vw, 1.4rem); line-height: 1.2; font-weight: 600; }
.gx-stage { position: relative; flex: 1 1 auto; min-height: 280px; margin: 0 18px; border-radius: 12px; overflow: auto; background: var(--gx-surface); box-shadow: inset 0 0 0 1px var(--gx-hair); }
.gx-plot { width: calc(100% - 88px); margin: 0 44px; height: clamp(300px, 58vh, 620px); }
@media (max-width: 640px) { .gx-plot { width: calc(100% - 64px); margin: 0 32px; } .gx-ledger-wrap { margin: 0 32px; } .gx-step.gx-prev { left: 0; } .gx-step.gx-next { right: 0; } }
.gx-ledger-wrap { margin: 0 44px; }
.gx-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 14px 22px 20px; }
.gx-actions .gx-spacer { flex: 1; }
.gx-step { position: absolute; top: 50%; z-index: 3; transform: translateY(-50%); }
.gx-step.gx-prev { left: 6px; }
.gx-step.gx-next { right: 6px; }
.gx-confirm { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 4px 4px 14px; border-radius: 999px; background: color-mix(in srgb, var(--down, #fb7185) 14%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--down, #fb7185) 50%, transparent); font-size: 0.88rem; }

.gx-sheet { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
.gx-sheet th { position: sticky; top: 0; z-index: 1; padding: 10px 14px; text-align: left; font-size: 0.75rem; font-weight: 600; color: var(--gx-dim); background: var(--gx-surface); border-bottom: 1px solid var(--gx-line); }
.gx-sheet td { padding: 9px 14px; border-bottom: 1px solid var(--gx-hair); }
.gx-sheet tbody tr:nth-child(even) td { background: var(--hover, rgb(255 255 255 / 0.04)); }
.gx-sheet th.gx-r, .gx-sheet td.gx-r { text-align: right; }

.gx-empty { margin-top: 16px; padding: 20px 20px; text-align: center; border-radius: 16px; }
.gx-empty > svg { display: block; margin: 0 auto 10px; color: var(--gx-accent); }
.gx-empty h2 { margin: 0; font-size: 1.1rem; font-weight: 600; color: var(--gx-ink); }
.gx-empty p { margin: 6px auto 0; max-width: 30rem; font-size: 0.9rem; color: var(--gx-dim); }
.gx-empty .gx-cta { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 18px; }
.gx-skel { height: 200px; margin: 0 0 20px; break-inside: avoid; border-radius: 16px; background: linear-gradient(100deg, var(--hover, rgb(255 255 255 / 0.04)) 30%, var(--gx-hair) 50%, var(--hover, rgb(255 255 255 / 0.04)) 70%); background-size: 200% 100%; animation: gx-shimmer 1.6s linear infinite; }
@keyframes gx-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) {
  .gx-print, .gx-pin, .gx-skel { transition: none; animation: none; }
  .gx-print:hover, .gx-print:focus-within, .gx-print:active { transform: none; }
}
.gx-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`
