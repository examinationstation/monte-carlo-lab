# Wave 9 brief: "Hyperreal" UI rework

The user's request: rework the UI with **scroll transitions**, **glass panels**, **more imagery in the backgrounds**, make it **super highly interactive**, "almost over-developed" in design, **but more concise**, and **more hyperrealistic**. Keep all backend behaviour the same. These are strictly UI changes.

Start from Wave 8 "Nebula" (`docs/plans/ui_kit.md`, `docs/plans/ui_redesign_brief.md`). Its hard rules all still apply. In short:
- Never edit `backend/`.
- `src/api/*`, `src/state/resultStore.ts` and `src/api/types.ts` are read-only.
- Keep every feature, route, test intent, SAMPLE badge and "not investment advice" notice.
- Keep the Alt+digit shortcuts, Ctrl+K, the Plotly privacy config, lazy Plotly and the bundle budget (entry ≤ 300 kB gzip).
- Every number shown comes from code that ran.
- Edit only the files you own (`docs/plans/wave9.json`).
- Write files with Write/Edit only. No `git commit`, no `git push`, no npm installs (framer-motion and lucide-react are already installed).

## Design direction (decided)

### 1. Hyperreal glass
Panels look like real frosted glass sitting over a lit scene:
- `backdrop-filter: blur(18–24px) saturate(160%)`;
- a 1 px specular top edge (a gradient border, bright at the top and fading down);
- an inner highlight (`inset 0 1px 0 rgb(255 255 255 / .08)`);
- soft layered drop shadows;
- a subtle film-grain noise layer (an inline SVG `feTurbulence` data URI, opacity at most 0.05);
- a **pointer-following specular sheen**: a radial highlight at the cursor, set with CSS vars `--mx/--my` by one shared pointer handler, not one listener per card.

Light theme: milky glass on a pale, lit background.

### 2. Background imagery (decorative, never data-like)
- **One** full-viewport `<canvas>` (2D context, never WebGL: Wave 8 lesson, the WebGL context cap) behind everything. It draws an animated **aurora** (slow, drifting, blurred colour ribbons in the accent hues), a **depth starfield** with parallax on scroll and pointer, and faint flowing **contour lines** (topographic-style isolines from smooth noise).
- Rules:
  - no axes, labels or numbers;
  - ≤ 30 fps;
  - devicePixelRatio capped at 1.5;
  - pause when `document.hidden`;
  - draw a single static frame when `prefers-reduced-motion`;
  - must not throw where the canvas or 2D context is unavailable (jsdom).
- Each nav group gets a hue shift of the aurora (Overview cyan, Simulate cyan-violet, Predict violet-magenta, Strategy teal-amber, Workspace slate), so moving between areas changes the light.
- **Page hero art:** each `PageHeader` sits on a generated SVG artwork band (a layered mesh or contour pattern seeded by view id, deterministic) with a parallax offset on scroll. It is decorative only, `aria-hidden`.
- No external images, fonts or CDNs (privacy and offline).

### 3. Scroll transitions and motion (framer-motion, already installed)
- **Scroll reveal:** sections, stat grids and chart cards fade, rise and un-blur as they enter the viewport (`whileInView`, once, at most 450 ms, staggered children). A shared `<Reveal>` / `<RevealGroup>` handles it.
- **Smooth scrolling:** CSS `scroll-behavior: smooth` on the scroller, plus an in-page **section rail**: a small sticky "on this page" dot nav that appears when a view has 3 or more sections, highlights the current one (IntersectionObserver) and scrolls smoothly to it.
- **Scroll progress:** a thin gradient bar at the top of the content area.
- **Compact header on scroll:** the top bar gains stronger glass and shrinks slightly after 24 px of scroll.
- **View transitions:** the active view enters with a short fade, rise and de-blur (≤ 260 ms). The sidebar's active pill slides between items (`layoutId`).
- All of this is disabled by `prefers-reduced-motion`: content just appears. Tests (jsdom) must see the content without waiting for animations. framer-motion in jsdom: make sure `IntersectionObserver` is stubbed in `tests/setup.ts`, or render without the reveal when it's missing.

### 4. Interactivity
- **Tilt:** stat tiles and quick-start cards tilt up to 6° toward the pointer, with a perspective and a moving sheen. No tilt on touch or with reduced motion.
- **Magnetic primary buttons** (≤ 6 px pull) and a click ripple on buttons.
- **Stat tiles:** a count-up for API numbers (exists), a hover state that reveals the plain-English tooltip, and a gentle glow in the tile's tone.
- **Charts:**
  - 3D surfaces get realistic lighting: Plotly `lighting` (ambient around 0.55, diffuse 0.7, specular 0.35, roughness 0.5, fresnel 0.2) and `lightposition`, with contour projections on the floor.
  - The Home hero terrain slowly **auto-orbits** (via `Plotly.relayout` on the camera, at most 10 fps, throttled through usePlotly's guarded API). It pauses on hover, drag, hidden or reduced motion, and has a visible pause button.
- **Command palette and sidebar:** hover previews; the sidebar shows the view's one-line question as a tooltip on hover in rail mode.
- **Keyboard:** everything stays reachable. Tilt and magnetic effects are pointer-only and never move focus targets.

### 5. More concise
"Over-developed design, concise words." Cut copy, not features:
- `PageHeader` question: one short line, at most about 60 characters.
- Long help text moves into `InfoTip`s.
- Forms: keep the essential fields visible and put the rest in a collapsible **"Advanced"** disclosure (a `<details>`-style component in the kit, keyboard accessible, remembering whether it was open per view in `sessionStorage`). Defaults are unchanged, and submitting still sends the same request.
- Empty states: one line plus quick-start buttons.
- Home: the hero, one row of 3 key numbers, quick-start cards and recent runs. Drop or condense any prose paragraph.
- Never remove a disclaimer, a SAMPLE badge, an error message or a metric.

### 6. Performance and safety
- The background canvas costs less than 2 ms per frame at 1440 px.
- No layout thrash: the pointer handler writes CSS vars inside rAF.
- No new WebGL contexts. 3D chart count and behaviour are unchanged.
- Tests must not get slower. Animations are off under `prefers-reduced-motion` and in jsdom.
- Contrast: text on glass stays WCAG AA in both themes (extend `tests/shell/tokens.test.ts` for any new token pairs). Add `.text-on-art` handling if a header sits on artwork, so the text keeps AA against the darkest/lightest art pixel (use a scrim).

## Return (per `agents/builder.md`)
- **Result:** files, components and APIs added.
- **Verified:** real tsc, vitest and build output, plus anything you checked in a browser.
- **Doubts.**
