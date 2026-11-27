/**
 * Gallery materials: glass "photo prints" with a bevel, a contact shadow and a gloss, a glass lightbox and a
 * ledger. Colours come from the theme tokens (with fallbacks) so both themes work.
 */
export const GALLERY_CSS = `
:root, .gx-root { --gx-ink: var(--text, #e6eaf2); --gx-dim: var(--text-dim, #a9b3c6); --gx-line: var(--border-strong, rgb(148 163 184 / 0.28)); --gx-accent: var(--accent, #22d3ee); --gx-surface: var(--surface, #0d1322); }
.gx-hero { position: relative; overflow: hidden; padding: 34px clamp(20px, 4vw, 44px) 30px; border-radius: 38px 10px 38px 10px; isolation: isolate;
  background: linear-gradient(135deg, rgb(251 146 60 / 0.16), rgb(244 114 182 / 0.12) 45%, rgb(139 92 246 / 0.16)), var(--glass, rgb(19 27 47 / 0.84));
  box-shadow: inset 1.5px 1.5px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.5)), inset -1.5px -1.5px 0 rgb(0 0 0 / 0.25), inset 0 0 40px rgb(255 255 255 / 0.04), 0 2px 3px rgb(0 0 0 / 0.3), 0 30px 50px -28px rgb(0 0 0 / 0.55);
  backdrop-filter: blur(14px) saturate(1.25); }
.gx-hero::before { content: ''; position: absolute; z-index: -1; width: 380px; height: 380px; right: -90px; top: -190px; border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, rgb(251 191 36 / 0.45), rgb(244 114 182 / 0.18) 55%, transparent 72%); filter: blur(6px); }
.gx-hero::after { content: ''; position: absolute; z-index: -1; inset: 0; background: linear-gradient(115deg, rgb(255 255 255 / 0.1), transparent 32%); pointer-events: none; }
.gx-title { font-family: var(--font-display, inherit); font-size: clamp(2rem, 5vw, 3.1rem); line-height: 1.05; font-weight: 700; letter-spacing: -0.02em; color: var(--gx-ink); margin: 0; }
.gx-eyebrow { margin: 0 0 8px; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: var(--gx-accent); }
.gx-note { margin: 16px 0 0; font-size: 0.78rem; color: var(--gx-dim); }
.gx-lede { margin: 10px 0 0; max-width: 40rem; color: var(--gx-dim); font-size: 1.02rem; line-height: 1.5; }
.gx-coins { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 22px; }
.gx-coin { display: inline-flex; align-items: baseline; gap: 8px; padding: 9px 20px 9px 18px; border-radius: 999px;
  background: linear-gradient(180deg, rgb(255 255 255 / 0.14), rgb(255 255 255 / 0.03)); color: var(--gx-ink);
  box-shadow: inset 1px 1px 0 rgb(255 255 255 / 0.4), inset -1px -1px 0 rgb(0 0 0 / 0.22), 0 6px 14px -8px rgb(0 0 0 / 0.55); }
.gx-coin b { font-family: var(--font-display, inherit); font-size: 1.5rem; font-variant-numeric: tabular-nums; }
.gx-coin span { font-size: 0.82rem; color: var(--gx-dim); }

.gx-bar { position: relative; margin-top: 22px; padding: 16px clamp(14px, 3vw, 24px) 14px; border-radius: 10px 26px 10px 26px;
  background: var(--glass, rgb(19 27 47 / 0.84));
  box-shadow: inset 1px 1px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.4)), inset -1px -1px 0 rgb(0 0 0 / 0.2), 0 2px 3px rgb(0 0 0 / 0.25), 0 20px 34px -22px rgb(0 0 0 / 0.5); }
.gx-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.gx-row + .gx-row { margin-top: 10px; }
.gx-caption { min-width: 4.5rem; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--gx-dim); }
.gx-well { display: flex; align-items: center; gap: 8px; min-width: min(100%, 17rem); flex: 1 1 15rem; padding: 0 14px; height: 40px; border-radius: 999px;
  background: var(--field-bg, rgb(255 255 255 / 0.05)); box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.35), inset 0 -1px 0 rgb(255 255 255 / 0.1); color: var(--gx-dim); }
.gx-well input { flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--gx-ink); font: inherit; font-size: 0.92rem; }
.gx-well:focus-within { box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.35), 0 0 0 2px var(--gx-accent); }
.gx-select { height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--gx-line); background: var(--field-bg, rgb(255 255 255 / 0.05)); color: var(--gx-ink); font: inherit; font-size: 0.9rem; }

.gx-masonry { column-gap: 26px; columns: 1; margin-top: 28px; }
@media (min-width: 640px) { .gx-masonry { columns: 2; } }
@media (min-width: 1024px) { .gx-masonry { columns: 3; } }
@media (min-width: 1360px) { .gx-masonry { columns: 4; } }

.gx-print { position: relative; display: block; break-inside: avoid; margin: 0 0 28px; padding: 12px 12px 14px; border-radius: 26px 7px 26px 7px;
  background: linear-gradient(150deg, rgb(255 255 255 / 0.13), rgb(255 255 255 / 0.02) 40%), var(--glass, rgb(19 27 47 / 0.84));
  box-shadow: inset 1.5px 1.5px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.55)), inset -1.5px -1.5px 0 rgb(0 0 0 / 0.28), inset 0 0 22px rgb(255 255 255 / 0.04),
    0 1px 1px rgb(0 0 0 / 0.4), 0 7px 10px -5px rgb(0 0 0 / 0.4), 0 26px 32px -16px rgb(0 0 0 / 0.5);
  backdrop-filter: blur(10px) saturate(1.2); transition: box-shadow 200ms ease, transform 200ms ease; }
.gx-print:hover, .gx-print:focus-within { box-shadow: inset 1.5px 1.5px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.6)), inset -1.5px -1.5px 0 rgb(0 0 0 / 0.3), inset 0 0 22px rgb(255 255 255 / 0.06),
    0 2px 2px rgb(0 0 0 / 0.4), 0 14px 18px -6px rgb(0 0 0 / 0.42), 0 40px 46px -18px rgb(0 0 0 / 0.55); }
.gx-open { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 18px 4px 18px 4px; }
.gx-open:focus-visible { outline: 2px solid var(--gx-accent); outline-offset: 4px; }
.gx-photo { position: relative; aspect-ratio: 8 / 5; overflow: hidden; border-radius: 18px 4px 18px 4px; background: var(--gx-surface);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.16), inset 0 10px 20px -10px rgb(0 0 0 / 0.55), 0 1px 0 rgb(255 255 255 / 0.2); }
.gx-photo img, .gx-photo svg { display: block; width: 100%; height: 100%; object-fit: cover; }
.gx-photo::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(125deg, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0.04) 32%, transparent 33%), radial-gradient(120% 80% at 50% 120%, rgb(0 0 0 / 0.22), transparent 60%); }
.gx-mark { position: absolute; left: 10px; top: 10px; z-index: 1; padding: 2px 10px; border-radius: 999px; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.1em; color: #fff;
  background: linear-gradient(180deg, rgb(255 255 255 / 0.28), rgb(255 255 255 / 0.08)); box-shadow: inset 1px 1px 0 rgb(255 255 255 / 0.5), 0 3px 8px rgb(0 0 0 / 0.4); backdrop-filter: blur(6px); }
.gx-ledger-mini { padding: 12px 12px 10px; display: grid; gap: 0; }
.gx-ledger-mini .gx-lrow { display: grid; grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr)); gap: 8px; padding: 6px 4px; font-size: 0.74rem; color: var(--gx-ink); font-variant-numeric: tabular-nums; border-bottom: 1px solid rgb(148 163 184 / 0.14); }
.gx-ledger-mini .gx-lrow:nth-child(even) { background: rgb(255 255 255 / 0.04); }
.gx-ledger-mini .gx-lhead { font-size: 0.66rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--gx-dim); border-bottom: 1px solid var(--gx-line); }
.gx-ledger-mini .gx-lrow > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gx-r { text-align: right; }
.gx-photo.gx-paper { aspect-ratio: auto; background: linear-gradient(180deg, rgb(255 255 255 / 0.08), rgb(255 255 255 / 0.02)), var(--gx-surface); display: grid; align-content: start; }
.gx-cap { padding: 12px 46px 0 6px; min-height: 2.6rem; }
.gx-cap h3 { margin: 0; font-size: 0.98rem; line-height: 1.3; font-weight: 650; color: var(--gx-ink); }
.gx-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 6px; font-size: 0.78rem; color: var(--gx-dim); }
.gx-meta .gx-tk { font-family: var(--font-mono, monospace); font-weight: 600; color: var(--gx-ink); }
.gx-pin { position: absolute; right: 20px; bottom: 18px; z-index: 2; display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; border: 0; color: #fff;
  background: linear-gradient(180deg, rgb(15 23 42 / 0.55), rgb(15 23 42 / 0.75)); box-shadow: inset 1px 1px 0 rgb(255 255 255 / 0.35), 0 4px 10px rgb(0 0 0 / 0.45); backdrop-filter: blur(6px); }
.gx-pin[aria-pressed='true'] { background: linear-gradient(135deg, #f59e0b, #ec4899); }
.gx-pin:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.gx-saved { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: var(--gx-ink); }

.gx-scrim { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: clamp(8px, 2vw, 28px); background: rgb(3 5 14 / 0.72); backdrop-filter: blur(10px) saturate(1.1); }
.gx-box { position: relative; display: flex; flex-direction: column; width: min(1180px, 100%); max-height: 100%; overflow: hidden; border-radius: 34px 10px 34px 10px;
  background: linear-gradient(150deg, rgb(255 255 255 / 0.1), transparent 40%), var(--gx-surface); color: var(--gx-ink);
  box-shadow: inset 1.5px 1.5px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.5)), inset -1.5px -1.5px 0 rgb(0 0 0 / 0.3), 0 4px 6px rgb(0 0 0 / 0.4), 0 50px 90px -30px rgb(0 0 0 / 0.8); }
.gx-box.gx-small { width: min(30rem, 100%); padding: 26px; border-radius: 28px 8px 28px 8px; }
.gx-head { display: flex; align-items: flex-start; gap: 12px; padding: 20px 22px 12px 26px; }
.gx-head h2 { margin: 0; font-family: var(--font-display, inherit); font-size: clamp(1.15rem, 2.4vw, 1.5rem); line-height: 1.2; }
.gx-stage { position: relative; flex: 1 1 auto; min-height: 280px; margin: 0 18px; border-radius: 22px 5px 22px 5px; overflow: auto; background: var(--gx-surface);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12), inset 0 14px 28px -16px rgb(0 0 0 / 0.55); }
.gx-plot { width: calc(100% - 88px); margin: 0 44px; height: clamp(300px, 58vh, 620px); }
@media (max-width: 640px) { .gx-plot { width: calc(100% - 64px); margin: 0 32px; } .gx-step.gx-prev { left: 0; } .gx-step.gx-next { right: 0; } }
.gx-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 14px 22px 20px; }
.gx-actions .gx-spacer { flex: 1; }
.gx-step { position: absolute; top: 50%; z-index: 3; transform: translateY(-50%); }
.gx-step.gx-prev { left: 6px; }
.gx-step.gx-next { right: 6px; }
.gx-confirm { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 4px 4px 14px; border-radius: 999px; background: rgb(248 113 113 / 0.14); box-shadow: inset 0 0 0 1px rgb(248 113 113 / 0.5); font-size: 0.88rem; }

.gx-sheet { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
.gx-sheet th { position: sticky; top: 0; z-index: 1; padding: 10px 14px; text-align: left; font-size: 0.74rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--gx-dim); background: var(--gx-surface); border-bottom: 2px solid var(--gx-line); }
.gx-sheet td { padding: 9px 14px; border-bottom: 1px solid rgb(148 163 184 / 0.14); }
.gx-sheet tbody tr:nth-child(even) td { background: rgb(255 255 255 / 0.04); }
.gx-sheet th.gx-r, .gx-sheet td.gx-r { text-align: right; }

.gx-empty { margin-top: 28px; padding: 36px 24px; text-align: center; border-radius: 40px 10px 40px 10px; background: var(--glass, rgb(19 27 47 / 0.84));
  box-shadow: inset 1.5px 1.5px 0 var(--glass-edge-hi, rgb(255 255 255 / 0.4)), inset -1.5px -1.5px 0 rgb(0 0 0 / 0.22), 0 26px 40px -24px rgb(0 0 0 / 0.5); }
.gx-empty h2 { margin: 0; font-size: 1.35rem; color: var(--gx-ink); }
.gx-empty p { margin: 8px auto 0; max-width: 34rem; color: var(--gx-dim); }
.gx-empty .gx-cta { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 20px; }
.gx-skel { height: 220px; margin: 0 0 28px; break-inside: avoid; border-radius: 26px 7px 26px 7px; background: linear-gradient(100deg, rgb(255 255 255 / 0.04) 30%, rgb(255 255 255 / 0.1) 50%, rgb(255 255 255 / 0.04) 70%); background-size: 200% 100%; animation: gx-shimmer 1.6s linear infinite; }
@keyframes gx-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) {
  .gx-print, .gx-skel { transition: none; animation: none; }
}
.gx-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`
