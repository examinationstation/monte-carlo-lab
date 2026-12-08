# Wave 12 brief: "Welcome" (intro page, motion, simplicity)

Owner request (2026-12-07): review the site, then make it more extensive with an **intro page explaining what the whole site is about**, keep the Midnight Indigo theme with **more simplicity and minimalism**, **smooth transitions across the site**, and keep it **hyper realistic and hyper interactive**. Frontend only.

Inputs: `docs/review/wave12-visual.md` (rendered review, 48 screenshots) and `docs/review/wave12-code.md` (code map). Read the parts relevant to your task.

## Goal (checkable)

1. A new view `intro` (`#/intro`) explains the lab in plain words: what it is, the three things you can do (simulate, predict, test strategies), how to read the results, and what it will never do. First visit with an empty hash lands on it; deep links are never intercepted; the logo menu, top bar and Home link to it.
2. Every view change animates smoothly (View Transitions API, fallback to the existing `.view-enter` fade), with no ground flash, the top bar kept still, and nothing animated under `prefers-reduced-motion`.
3. Cards, links and buttons give hover lift and press feedback (under 250 ms). Menus and dialogs animate out as well as in.
4. Less clutter: lighter page headers, fewer repeated pills and info icons, friendlier error and empty states, and no view with large dead space. Word counts must not rise above the Wave 11 budget (`e2e/budget.spec.ts`), except that the new intro view gets its own cap.
5. All gates are green: `npm run build`, `npm run lint` (0 errors), `npm test`, `npm run check:bundle`, and the targeted Playwright specs.

## Kept rules (from Waves 10 and 11)

- Theme tokens in `src/theme.css` stay Midnight Indigo. Add tokens; do not change existing colour values.
- No sidebar. Every section keeps its label.
- No underscores, hyphens or dashes in visible text. Use `src/lib/words.ts` helpers.
- AA contrast on real pixels, both themes.
- Request bodies are byte-identical to Wave 11. `src/api/*` is untouched, and so is the backend.
- No invented numbers. Any number on the intro page comes from code that ran. An illustrative client-side simulation must be labelled `Illustration, not market data`, and its counts are derived from code (for example `VIEWS.length`) or left out.
- Research and education only, not investment advice, never places trades, never stores brokerage credentials. The intro says this once, plainly.
- Builders: edit only owned files. No git commands that change the tree (no stash, checkout, restore, reset, commit or push). No installs. Do not start or stop dev servers on ports 5173 or 8000. For Playwright, use `--output` set to a temp dir.

## Shared contracts (fixed now, so tasks can run in parallel)

- **Intro seen flag:** localStorage key `omega-intro-seen`, value `'1'`. The intro view sets it on mount (inside try/catch). The shell gate (t1) sends an empty hash or `#/` to `#/intro` only when the flag is absent, and always lets an explicit hash through. Unit test setup and the e2e helpers set the flag, so existing tests still land on Home.
- **Intro module:** `src/views/intro/index.tsx` has a **default export** of the view component, like the other views (`registry.tsx` loads it with `() => import('./intro/index')`).
- **ViewMeta for intro** (t1 adds it to `meta.ts`): id `intro`, label `Welcome`, title `Welcome to the lab`, icon `Sparkles`, group `Overview`, placed directly after Home. Its blurb and question follow the existing limits.
- **Motion utility classes** (t1 defines them in `theme.css`, other tasks may use them):
  - `.lift`: hover raise of 2 px with a soft shadow, plus focus-visible.
  - `.press`: active scale 0.98.
  - `.stagger > *`: enter animation with 40 ms steps (`--i` index variable optional).
  - All three are disabled under reduced motion and under `[data-motion="off"]`, if that attribute exists.
- **Effects:** `Tilt` and `Magnetic` (`components/motion`) can be revived by t1 as real but subtle effects, gated by the existing pointer and motion hooks. Use them only on the intro hero, the Home cards and the primary call to action.
