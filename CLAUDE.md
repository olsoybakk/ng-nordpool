# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# ng-nordpool

Angular 22 app that displays Nordpool day-ahead electricity spot prices.

## Links

- **GitHub repo:** https://github.com/olsoybakk/ng-nordpool
- **Live app:** https://olsoybakk.github.io/ng-nordpool/
- **GitHub Actions:** https://github.com/olsoybakk/ng-nordpool/actions

## Git workflow

`main` is protected — direct pushes are blocked (enforced on GitHub and by a local pre-push hook in `.githooks/pre-push`). All changes go through a PR. The repository only allows **squash merges** — use `gh pr merge <number> --squash` when merging. New clones need:

> **Never commit directly to `main`.** Always create a branch first, commit there, then open a PR.

> **Always ask the user before merging a PR.** Create and push the branch, open the PR, share the URL, then wait for explicit approval before running `gh pr merge`.

> **Always check CI before merging.** Run `gh pr checks <number>` and confirm all checks pass before attempting `gh pr merge`. If checks are still running, wait and re-run until they complete.

> **After merging, always delete the branch** — both remote (`git push origin --delete <branch>`) and local (`git branch -D <branch>`). Then run `git checkout main && git pull`.

> **After merging, always clean up `.playwright-mcp/`** — run `rm -rf .playwright-mcp/` to remove screenshots and snapshots left from Playwright MCP sessions. The directory is gitignored, so this is housekeeping rather than a safety net. Also delete any stray `*.png` / `*.jpg` files that ended up in the project root (`rm -f *.png *.jpg`) — those are **not** ignored and will be picked up by `git add -A`.

```bash
git config core.hooksPath .githooks
```

## Playwright MCP

`.mcp.json` configures the Playwright MCP server (`npx @playwright/mcp@latest`).
With the dev server running (`npm run dev`), Claude Code can navigate to
`http://localhost:3000`, take screenshots, click elements, and inspect the live app.
Screenshots and snapshots are written to `.playwright-mcp/`, which is gitignored.
Restart Claude Code after changing `.mcp.json` for the update to take effect.

`.mcp.json` is in `.gitignore` and must never be committed. Default content:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest", "--output-dir", ".playwright-mcp"]
    }
  }
}
```

> **Screenshots must never be saved to the project root.** The `--output-dir .playwright-mcp` arg above enforces this for auto-saved files. When calling `browser_take_screenshot` with an explicit path, always use a path inside `.playwright-mcp/` (e.g. `.playwright-mcp/my-shot.png`).

## Commands

```bash
npm start          # dev server at http://localhost:4200
npm run dev        # dev server at http://localhost:3000
npm run build      # production build → dist/ng-nordpool/browser/
npm run watch      # incremental dev build (watch mode)
npm test           # all unit tests (vitest via @angular/build:unit-test)
ng test --include="**/app.spec.ts"  # single test file
npx prettier --write .  # format all files
```

There is no linter configured (no ESLint or similar). Prettier config is in `.prettierrc` (`printWidth: 100`, `singleQuote: true`, `angular` HTML parser).

## TypeScript

`tsconfig.json` has `strict: true` plus `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, `noFallthroughCasesInSwitch`, and `noImplicitOverride`. Angular templates use `strictTemplates` and `strictInjectionParameters`. All new code must satisfy these.

## Angular Signals

Component state uses `signal()` / `effect()` rather than `BehaviorSubject`. Exception: `zoomRange` in `PriceChartComponent` is a `BehaviorSubject` so the private `_vm$` combineLatest receives the new value synchronously within event handlers, preventing a flicker render. Cleanup uses `inject(DestroyRef).onDestroy(...)` instead of `ngOnDestroy`. Store observables (`store.select(...)`) are kept as observables for the template `async` pipe; signals are used for purely local UI state (`chartMode`, `theme`, `isFullscreen`, `tooltipData`, etc.). `PriceChartComponent` is an exception — its view model is exposed as a `vm` signal via `toSignal(_vm$)` rather than an async-piped observable. `@ngrx/entity` is installed but not used.

Every component uses Angular 22's default `OnPush` change-detection strategy (no component sets `changeDetection` explicitly anymore). This is why store-derived local state must be a signal (`toSignal(...)`) or read via the `async` pipe rather than a plain field mutated from inside an RxJS `.subscribe()` callback — a plain-field mutation from a subscription (as opposed to from a template-bound event handler) doesn't schedule a re-render under OnPush. `ControlsComponent`'s `currentArea`/`currentDate`/`currentRangeDays`/`areas` are signals for exactly this reason.

## Environment

The API base URL is configured via `.env` (committed, default values) and `.env.local` (gitignored, local overrides). `scripts/generate-env.js` reads both files plus `process.env` (highest priority) and writes `src/environments/environment.ts` before every build or dev server start. Priority: `process.env` > `.env.local` > `.env`.

`src/environments/environment.ts` is gitignored and generated — never edit it directly. To override the URL locally, create `.env.local` with `NORDPOOL_API_URL=<your-url>`.

`src/environments/build-info.ts` is committed with `BUILD_DATE = '1970-01-01T00:00:00.000Z'` as a default placeholder. The `prebuild` npm script overwrites it with `new Date().toISOString()` before every production build. `DashboardComponent` imports `BUILD_DATE`, formats it to `YYYY.MM.DD HH:mm` in the client's local timezone, and displays it as a two-line label (date / time) inside the hamburger menu.

## Data source

`{nordpoolApiUrl}?date={YYYY-MM-DD}&market=DayAhead&deliveryArea={AREA,...}&currency=NOK`

Free, no API key. Returns 15-minute interval data for all requested areas in one response (`multiAreaEntries`), with prices in `NOK/MWh`. The service maps each 15-min entry directly to `HourlyPrice`, converting `NOK/MWh → øre/kWh` (÷ 10). `time_start`/`time_end` use `localDeliveryStart`/`localDeliveryEnd` (CET/CEST local time, no timezone suffix) — parsed as local time by JS `Date`.

The app covers 15 areas across 7 countries (NO1–NO5, SE1–SE4, DK1/DK2, FI, EE, LT, LV) plus `SYS` — the Nordpool system price, labelled simply **Nordpool** in the UI. **Every** area is requested for each date in one call, regardless of which countries are enabled — the enabled countries (default Norway alone, extended with the flag toggles) only control what is displayed, so toggling a country never hits the network. `currency=NOK` is requested for the Baltic areas too, so the chart stays directly comparable and the "øre/kWh" (English) / "øre/kWt" (Norwegian) unit label stays valid across every area.

**Nordpool publishes more area codes than this app models.** The full list also includes Central Western Europe (`AT`, `BE`, `FR`, `GER`, `NL`, `PL`) and South East Europe (`BG`, `TEL`). The API returns **no data** for any of them through this proxy — verified across multiple dates, `currency=EUR`, `market=N2EX_DayAhead`, and requesting them alone; the response is always HTTP 200 with 96 entries and no key for those zones. They are deliberately not modelled: a country toggle that switches on and draws nothing is worse than no toggle. Re-probe before adding any of them. Note also that `GER` — not `DE-LU` — is the correct German code.

## Architecture

### State (NgRx)

Feature key: `prices`. Single feature slice — no root reducer needed beyond this.

```
src/app/store/prices/
  prices.actions.ts    requestPriceData
                       loadAllAreaPrices{date, at} /
                         loadAllAreaPricesSuccess{date, results} /
                         loadAllAreaPricesFailure
                       detectLocation
                       selectArea / selectDate / setDateRangeDays
                       toggleCountry / setEnabledCountries
                       toggleSelectedAreaOnly
                       setNotification / clearNotification
  prices.reducer.ts    initialState: {
                         allAreaPricesByDate{}, attemptsByDate{}, selectedArea,
                         enabledCountries, selectedDate:today, dateRangeDays:1,
                         selectedAreaOnly (from localStorage, default false),
                         allAreasLoadingCount:0, error, notification:null
                       }
                       hydrateCountries() / hydrateArea() validate the localStorage values
                         on startup (both exported for tests, since initialState is computed
                         at import time). An area whose country is disabled is rejected.
                       loadAllAreaPrices records attemptsByDate[date] = action.at.
                       loadAllAreaPricesSuccess REPLACES allAreaPricesByDate[date] — every
                         fetch covers all areas, so the result is the whole day.
                       loadAllAreaPricesFailure sets state.error (only the not-configured
                         case — it drives the error banner).
                       toggleCountry / setEnabledCountries re-sort into COUNTRIES order,
                         refuse to leave zero countries enabled, and reassign selectedArea
                         when its country is switched off.
                       selectArea auto-enables that area's country.
  prices.effects.ts    loadAllAreaPrices$ → NordpoolService.getDayPrices(date) via mergeMap;
                         empty results (no areas with data, including when API returns
                         entries with empty entryPerArea) OR HTTP error →
                         loadAllAreaPricesSuccess (results:{}) + setNotification. The
                         not-configured error → loadAllAreaPricesFailure instead. A
                         *partial* miss is silent — that area simply has no line.
                       clearNotificationAfterDelay$ → switchMap + timer(5000) →
                         clearNotification (resets timer on each new notification)
                       planPriceFetches$ → requestPriceData / selectDate /
                         setDateRangeDays → runs planDateFetches() over the active dates,
                         emitting one loadAllAreaPrices per date that still needs one.
                         Country / area changes are NOT triggers — every area is already
                         loaded. The ONLY place loadAllAreaPrices is constructed.
                         Deliberately not keyed on loadAllAreaPricesSuccess — that would
                         close the loop and let it re-plan itself indefinitely.
                       detectLocation$ → LocationService.detectPriceArea() → selectArea;
                         catchError → EMPTY (silent fallback, keeps default NO1)
                       persistSelectedArea$ / persistEnabledCountries$ → state-driven
                         (store.select + skip(1) + distinctUntilChanged), writing to
                         localStorage (dispatch: false). State-driven rather than
                         payload-driven because the reducer can correct selectedArea;
                         skip(1) is load-bearing — store.select emits immediately on
                         subscribe, and writing the hydrated default before ngOnInit runs
                         would permanently suppress first-visit geolocation.
                       persistDateRangeDays$ → tap setDateRangeDays, writes to
                         localStorage (dispatch: false)
                       persistSelectedAreaOnly$ → state-driven like persistSelectedArea$
                         (skip(1) + distinctUntilChanged), key 'selectedAreaOnly'
  prices.selectors.ts  selectAllPrices, selectSelectedArea, selectEnabledCountries,
                       selectEnabledAreas, selectSelectedDate, selectDateRangeDays,
                       selectAllAreasLoading, selectError,
                       selectCurrentPrice, selectCurrentPriceInRange, selectDailyStats,
                       selectRangeStats, selectNotification, selectActiveDates,
                       selectMergedAreaPrices, selectSelectedAreaOnly, selectVisibleAreas
                       selectVisibleAreas: [selectedArea] when selectedAreaOnly is on,
                         otherwise selectEnabledAreas. This is what the line chart draws
                         (lines, tooltip rows and y-scale all follow it).
                       selectAllPrices: derived — allAreaPricesByDate[selectedDate]
                         [selectedArea] ?? []. There is no separate single-area fetch.
                       selectEnabledAreas: areasForCountries(enabledCountries), in
                         canonical COUNTRIES order.
                       selectMergedAreaPrices filters by enabled country, so a disabled
                         country's data stays in allAreaPricesByDate and re-enabling it
                         costs no requests.
                       selectCurrentPriceInRange: like selectCurrentPrice but checks
                         allAreaPricesByDate[today][selectedArea] — returns the current
                         slot whenever today falls within the active date range, even
                         when selectedDate is not today (e.g. tomorrow + multi-day)
                       selectRangeStats: min/max/avg across all days in the active date
                         range for the selected area. Used by stats-bar.
  fetch-plan.ts        planDateFetches(state, dates, now) → string[] of dates to fetch —
                       pure, so it is tested without the store. Skips a date that has
                       data, or that was attempted within ATTEMPT_TTL_MS (15 min). Each
                       date is one HTTP request covering every area. `now` is a parameter
                       rather than a Date.now() call, keeping the planner deterministic.
src/app/store/index.ts re-exports all of the above
```

### Services

All four are `providedIn: 'root'` singletons and live under `src/app/core/services/`, per the app-wide-singletons-belong-in-core convention.

`src/app/core/services/price-cache.service.ts` — FIFO localStorage cache keyed by date (e.g. `"2026-05-13"`), each entry holding every area's prices for that day (`DayPrices`). Holds up to `MAX_ENTRIES = 16` days (~2.2 MB) — enough for one full 14-day range while staying well inside the typical 5 MB localStorage quota. Inserting an existing key moves it to the back; `load()` trims an oversized persisted array so a shrunk constant converges immediately rather than one entry per write, and removes the legacy per-area cache (`nordpool_price_cache`). Silently falls back to in-memory if `localStorage` is unavailable (quota exceeded, private browsing).

`src/app/core/services/nordpool.service.ts` — one method: `getDayPrices(date)` fetches **every** area in `PRICE_AREAS` for that date in a single request. It checks `PriceCacheService` first and caches the whole day on a non-empty result; an empty day is not cached, so an unpublished date is retried later. Each 15-min `multiAreaEntries` entry maps directly to a `HourlyPrice` (÷ 10 for NOK/MWh → øre/kWh), yielding up to 96 entries per area with no per-hour averaging. An area is only included if `toIntervalPrices` returns a non-empty array — entries where `entryPerArea` is `{}` (prices not yet published) are filtered out, keeping the result `{}` so the effect's no-data check triggers correctly.

`src/app/core/services/location.service.ts` — `detectPriceArea()` wraps `navigator.geolocation.getCurrentPosition` in an Observable, calls `nominatim.openstreetmap.org/reverse` for the country code, then maps to a `PriceArea`:

- Norway: lat/lon → NO1–NO5 (approximate bidding-zone boundaries)
- Sweden: lat → SE1–SE4; Denmark: lon split at 10° → DK1/DK2
- FI, EE, LT and LV map to their single area
- Any other country → NO1 (including visitors in the unmodelled CWE/SEE zones)

A detected area auto-enables its country, because the `selectArea` reducer handler does.

`src/app/core/services/language.service.ts` — signal-based i18n, not NgRx. `_lang` signal (`Lang = 'en' | 'nb'`) defaults to `'nb'`, initialised from `localStorage['lang']`; `t` is a `computed()` over `src/app/i18n/translations.ts` (`Translations` interface, ~60 keys, one object per language). `toggleLang()` flips between `'en'`/`'nb'` and persists (via `safeLocalStorageSet`, see Persistence below). Consumed directly (not via the store) by `dashboard`, `controls`, `country-toggles`, `price-chart`, `price-table`, and `stats-bar` for template strings, and by `prices.effects.ts` for `setNotification` message text (`failedToLoad`, `dataNotAvailable`).

### Models

`src/app/models/price.model.ts` — `HourlyPrice` (`ore_per_kWh`, `time_start`, `time_end`), `PricesState`, `PriceArea` union (15 areas + `SYS`), `PRICE_AREAS` display list, `AREA_COLORS` record (see the country-hue-family decision below), plus the country model: `CountryCode`, `Country` (`code`, `nameKey`, `areas`), `COUNTRIES` (canonical order, `SYS` last as the system-price reference), `AREA_COUNTRY`, `areasForCountries()`, `DEFAULT_COUNTRIES` (`['NO']`), and the `isCountryCode` / `isPriceArea` guards. The country model lives here rather than in its own file because `PricesState` needs `CountryCode`, which a separate `country.model.ts` would turn into an import cycle.

### Components

All standalone. No shared module.

```
src/app/components/
  controls/       Custom area dropdown + date <input> with ‹/› prev/next day buttons
                  + Days stepper (1–14, ‹/› buttons + native <select>).
                  Date and Days controls are wrapped in a `.date-range-row` flex
                  container so they share a row down to 375px (the gap and date-input
                  padding tighten ≤640px to fit); at 320px they wrap rather than overflow.
                  maxDate is tomorrow (Date.now() + 864e5). stepDate(±1) guards
                  against going past maxDate. Next button disabled at maxDate.
                  Area change → selectArea (no fetch — every area is already loaded).
                  Date change → selectDate (planPriceFetches$ fetches any missing
                    dates of the new range).
                  Clearing the date input resets to today: sets currentDate='' then
                    calls ChangeDetectorRef.detectChanges() to flush a CD cycle so
                    Angular's ngModel tracks '' as the current binding value, then
                    sets currentDate=today — the post-event CD sees ''→today and
                    writes to DOM (required in zoneless Angular; setTimeout does not
                    trigger CD without zone.js).
                  Range change → setDateRangeDays (effect handles fetching).
                  The area list is reactive: a subscription on selectEnabledAreas
                    filters PRICE_AREAS down to the enabled countries' areas, so the
                    dropdown can never point at a hidden area. currentAreaLabel looks up
                    the FULL list so the trigger never shows a bare code during the
                    transient between a country toggle and the area correction.
                    .area-select__options has max-height + overflow-y for the 20-entry case.
                  Custom dropdown (.area-select): replaces the native <select> to
                  allow per-option styling. Each option shows its area colour dot;
                  non-selected options at 0.8 opacity, selected at full opacity +
                  font-weight:600. Opens/closes on click; closes on outside click
                  (HostListener document:click) or Escape. Arrow Up/Down on the
                  trigger focuses the first/last option. Options have tabindex=0
                  with Enter/Space to select.
  stats-bar/      Now / Min / Avg / Max cards derived from store selectors.
                  Inputs: includeVat, showStromstotte.
                  "Now" uses selectCurrentPriceInRange so it appears whenever the
                  now-line is visible in the chart (not only when selectedDate === today).
                  Min/Avg/Max use selectRangeStats, which covers all days in the active
                  date range (not just the selected date).
                  effectiveOre() applies the strømstøtte formula (when showStromstotte)
                  and VAT factor in sequence, matching the chart's price transform.
  country-toggles/ Row of 7 flag buttons (one per country in COUNTRIES order) plus a
                  SYS chip, adding/removing whole countries. Its own full-width row under the chart
                  header, separated by a hairline (inset box-shadow), so 12 buttons don't
                  compete with the display toggles for the header row; flex-wrap gives 2–3 rows at 375px.
                  Flags are inline SVG in a shared 24×16 viewBox via a template @switch —
                  emoji flags render as bare letter pairs ("NO", "DK") on Windows, and a
                  template @switch avoids innerHTML and the sanitizer entirely.
                  Pill chips on --color-fill. Inactive = opacity .45 + grayscale(1);
                  active = full colour + accent-tinted background. The flag IS the content,
                  so it is desaturated rather than recoloured the way the text toggles are.
                  The last enabled country's button is [disabled], mirroring the reducer
                  guard so the constraint is visible rather than a silent no-op.
                  A "Bare Norge" / "Norway only" reset appears whenever more than Norway
                  is enabled — switching 11 countries off one at a time is tedious.
  price-chart/    Pure SVG chart (no charting lib). Inputs: chartMode, includeVat,
                  showNorgespris, showStromstotte. Selects date range from store for multi-day data.
                  Y scale: both modes snap min to floor-25 and max to ceil-25 of
                    (full-dataset values ± 5 øre buffer). Horizontal grid lines at
                    every 50 øre; vertical day boundary lines in multi-day mode
                    (hidden for single day). Both use stroke: --color-text with
                    vector-effect:non-scaling-stroke so they render at 1 CSS pixel
                    on mobile instead of ~0.25px.
                    Scale is always derived from the complete unsliced dataset so the
                    y-axis stays fixed while zooming.
                    Visible reference lines (Norgespris rates for the range, the
                    strømstøtte threshold) are folded into both scales, so a line below
                    the prices is drawn at its true value instead of being clamped to
                    the bottom edge. Bar colour tertiles use the prices alone, so
                    toggling a reference line never recolours bars.
                    Norgespris and the strømstøtte threshold are only drawn (and only
                    counted in the scale / tooltip) next to a Norwegian series: bar mode
                    checks the selected area, line mode checks the visible areas. Gated
                    inside buildViewModel, not in the dashboard, so it changes in the
                    same tick as the area set. The vm carries showNorgesprisBar /
                    showNorgesprisLine; pricesBySlot picks one by chartMode.
                  Bar mode: colour-coded bars (low/mid/high by tertile); current
                    hour highlighted. Y scale = single-area snapped min/max (full day).
                  Line mode: step chart — two SVG points per hour (left + right
                    edge at same Y) producing a staircase with a plain <polyline>.
                    One polyline per *visible* area (selectVisibleAreas is a stream of
                    _vm$ and a buildViewModel parameter); selected area renders on top
                    (sorted last). The right-edge area labels run a collision pass —
                    with 16 lines they would otherwise overlap, so labels closer than
                    labelSize × 1.1 to an already-placed one are dropped (showLabel:false).
                    The selected area is resolved first and so always keeps its label.
                    Y scale = global snapped min/max across all areas (full dataset).
                    Uses selectMergedAreaPrices for multi-day data across all areas.
                  Both modes: dashed vertical "now" line shown whenever today falls
                    within the visible date range (single-day: selectedDate === today;
                    multi-day: oldest date ≤ today ≤ selectedDate); hover tooltip;
                    fullscreen toggle; pinch-to-zoom; scroll-to-zoom.
                  Chart height (dims()): mobile (<640px) 38% of viewport height;
                    short screens (height ≤ SHORT_VIEWPORT_H = 500, landscape phones)
                    75%; portrait ≥640px in line mode 55%; otherwise container height
                    in line mode (fit-to-viewport layout), fixed CHART_H in bar mode.
                    The fit-to-viewport layout (`.dashboard--viewport`) is only active
                    in landscape, ≥640px wide and >500px tall — outside it the container
                    is content-sized, so sizing from it would collapse to the 200-unit
                    floor. SHORT_VIEWPORT_H mirrors the (max-height: 500px) queries in
                    dashboard.component.scss.
                  VAT: prices multiplied by 1.25 when includeVat is true (NO4 exempt).
                  Norgespris: dashed reference line when showNorgespris is true. The
                    rate is per delivery date — NORGESPRIS_SCHEDULE / norgesprisOre() in
                    utils/pricing.ts: 40 øre/kWh excl. VAT through 2026, 45 from
                    2027-01-01 (× VAT_FACTOR when includeVat). Drawn as a step <polyline>
                    (norgesprisBar / norgesprisLine: { points, labelY }) so a range
                    spanning New Year steps at midnight; the label sits on the last
                    visible segment. The toggle's title shows the rate for the selected
                    date via a {ore} placeholder. Also injected into the tooltip as a
                    TooltipEntry (isNorgespris: true) sorted by price value alongside
                    the other areas (not always at the bottom).
                  Strømstøtte: when showStromstotte is true, all displayed prices are
                    recalculated via applyStromstotte() — prices ≤ 77 øre/kWh excl.
                    VAT are unchanged; prices above are compressed to
                    0.1 × spot + 0.9 × 77 (90% covered). A dashed threshold line is
                    drawn at 77 øre (or 96.25 incl. VAT) using --color-norgespris.
                    The transformation is applied inside displayOre() before the VAT
                    factor, affecting bars, line points, y-scale, and tooltip prices.
                    Norgespris and Strømstøtte are independent toggles — both can be
                    active simultaneously.
                  Zoom: slot-range slicing (zoomRange → [startSlot, endSlot]).
                    buildViewModel re-maps the visible window to fill the full chart
                    width; x-labels, now-line, and hourStep adapt to the visible window;
                    y-scale is anchored to the full dataset. A ↺ reset button appears
                    above the chart when zoomed.
                    Pinch-to-zoom: two-finger gesture on mobile. Uses the same
                    floor-based formula as scroll-zoom (centerFrac =
                    (centerSlot - initZs) / initVisible) to keep the slot under
                    the pinch midpoint fixed. Tooltip and hover line are hidden
                    during the gesture.
                    Scroll-to-zoom: mouse wheel / trackpad on desktop. Uses
                    Math.pow(1.003, deltaY) so trackpad (small deltaY) feels smooth
                    and mouse wheel (large deltaY) snaps. Both scroll- and pinch-zoom
                    delegate the actual range calculation to `clampZoomRange` in the
                    sibling `chart-math.ts` (floor-based formula:
                    Math.floor(cursorSlot) - Math.floor(cursorFrac * clamped)) to
                    guarantee the slot under the cursor is preserved after each zoom
                    step — this used to be duplicated inline in both handlers.
                    Tooltip and hover line are hidden on each wheel event.
                    `chart-math.ts` also holds `buildYTicks` (pure, unit-tested in
                    `chart-math.spec.ts`), extracted out of the component for the
                    same reason.
                  Scrollbar: shown when zoomed; position:absolute at the bottom of
                    .chart-outer with a surface background (no separator line),
                    so it never adds height to the card. A chart-outer--zoomed modifier
                    adds matching padding-bottom (20px desktop / 32px mobile) so axis
                    labels are not hidden behind it. touch-action:pan-x on the bar,
                    track, and thumb prevents iOS from intercepting horizontal swipes
                    as app-switcher gestures. Track height 20px on mobile (44px min-width
                    thumb). Thumb drag pans the visible window; track click pages left/right.
                    Entering the scrollbar clears hoveredSlot to hide the tooltip.
                  zoomRange is a BehaviorSubject<[number,number]|null> (not a signal)
                    so the private _vm$ combineLatest receives the new zoom value
                    synchronously within the same event handler, preventing an
                    intermediate render with the old chart state. A toSignal()-derived readonly is exposed
                    for template bindings. ResizeObserver watches .chart-wrapper (not
                    the host) so the scrollbar appearing never triggers a dims() change.
                  X-axis label density adapts to range: 3h / 6h / 12h / 24h steps
                    for 1 / ≤3 / ≤7 / 14-day ranges; further tightened when pinch-
                    zoomed to show 1h or 2h steps for short visible windows.
                    Day label thinning: dayLabelStep = ceil(estimatedDayLabelWidth /
                    svgUnitsPerDay) ensures only every Nth day boundary gets a label
                    so they never overlap — always starting from the first visible day.
                    Hour label suppression: hour labels within minSlotsFromBoundary
                    of any day boundary are hidden (same width estimate); on narrow
                    mobile this suppresses all intra-day hour labels entirely.
                    First day label x-offset: on mobile (yLabelInside) the leftmost
                    day label is clamped to start after the y-axis label area
                    (Math.max(natural x, offsetX + labelSize × 2.5 + 5)) so it
                    never collides with the "0" y-axis label at the bottom-left.
                    First-boundary extended clearance: because the first day label is
                    clamped rightward, hour labels inside that extended region would
                    still collide. minSlotsFromFirstBoundary adds the clamp offset
                    (labelSize × 2.5 + 5) to the normal clearance and is used for
                    bars in the first visible day; subsequent boundaries use the
                    standard minSlotsFromBoundary.
                    Both bar and line modes use the same showDayLabel / showHourLabel
                    fields computed in buildViewModel — no duplicate condition logic
                    in the template.
                  Hover column: semi-transparent fill (0.10 opacity) + a 1px center
                    line (0.30 opacity, vector-effect:non-scaling-stroke) to mark the
                    exact active slot.
                  Tooltip is an HTML div (not SVG) inside .chart-outer, with
                    pointer-events:none so it never blocks SVG mouse events. Closes
                    on both document:click and document:touchstart (iOS Safari does
                    not reliably bubble click from non-interactive elements).
                  Tooltip positioning: flips left when cursor is within 240px of the
                    right edge (rect.width - 240). Mouse: clamps vertically with a
                    half-height of 110px (line) / 35px (bar). Touch: three-state
                    anchor signal — 'above' (default, tooltip above fingertip) or
                    'below' (fallback when touch is within ~264px of the top).
                  Tooltip content: shows date when range > 1 day. Line mode lists all
                    areas + Norgespris (when active) sorted most→least expensive;
                    non-selected rows at 0.8 opacity, selected bold + accent background.
                    Bar mode shows only the selected area and Norgespris (when active).
                    When Strømstøtte is active, all area prices in the tooltip already
                    reflect effective post-support values (no separate tooltip entry).
                    `pricesBySlot` is a `computed()` on the component keyed off
                    `hoveredSlot()` and `vm()`, built lazily by `tooltipEntriesForSlot`
                    for just the hovered slot — not an eager array-per-slot field on
                    `vm` — so zoom ticks and resizes don't rebuild tooltip rows for
                    slots nobody is looking at.
                  Fullscreen uses CSS position:fixed (not the browser Fullscreen API).
                    dims() computed signal recalculates chartH and viewBox to fill
                    the card. width:auto on .chart-outer--fullscreen is critical —
                    without it the base width:100% overrides the right inset.
                  Scale-aware font sizing: dims() computes labelSize in SVG user
                    units so labels render at ~12px on screen regardless of viewport.
                    Text elements use [attr.font-size] (not CSS font-size).
                    font-family is set explicitly on the <svg> element (not via
                    font-family:inherit on <text>) because SVG does not reliably
                    inherit font-family from HTML parents in all browsers.
                    yLabelInside uses ww <= 640 (the CSS breakpoint), not a
                    labelSize threshold — keeps desktop labels outside the chart
                    and mobile labels inside regardless of the px target.
                    Y-axis <text> labels are rendered in a second @for loop after
                    the chart content (bars/lines) so they paint on top; grid
                    <line> elements stay in the first loop so they appear behind
                    data. Now-line y1 starts at nowLabelY + labelSize*0.4 so the
                    line does not draw through the NÅ label text.
                    When yLabelInside is true (mobile), labels get class
                    axis-label--inside which uses paint-order:stroke fill with a
                    4px (non-scaling) stroke in --color-surface — a per-glyph halo
                    that follows the exact letter outlines rather than a fixed rect.
                    buildYTicks (chart-math.ts) returns { val, y, labelY } — y is
                    the geometrically correct grid-line position; labelY is clamped
                    to max(y, labelSize*0.6) so the top tick's centered text never
                    extends above the SVG viewport (y<0) and gets clipped.
                  Line visibility: vector-effect:non-scaling-stroke keeps stroke
                    widths in screen pixels (without it a 1.5-unit stroke at 1500-wide
                    viewBox renders at ~0.3px on mobile). --line-drop-shadow CSS
                    variable adds a dark drop-shadow in light mode only, giving
                    light-coloured lines contrast against the white background.
  price-table/    Up to 96-row table (one row per 15-min interval). Current
                  interval row highlighted + "Now" badge.
                  Only shown when chartMode === 'bar'.
                  Inputs: includeVat, showStromstotte. Uses the same shared
                  displayOre() from utils/pricing.ts as the chart, so displayed prices
                  always match.

src/app/pages/
  dashboard/      Owns chartMode, includeVat, showNorgespris, showStromstotte signals.
                  Header tagline: dateLabel computed signal formats the selected date
                    (single day) or range (multi-day) using Intl.DateTimeFormat with
                    the active locale (nb-NO / en-GB); reacts to date, range, and
                    language changes. Returns '' for empty/invalid dates.
                  Theme toggle and hamburger menu button are `position:fixed` at
                  top-right (1rem / 1.5rem plus safe-area insets, `z-index:200`) as 36px
                  round glass buttons, so they stay pinned regardless of scroll or sticky-header state. The hamburger
                  menu dropdown contains: build timestamp (`YYYY.MM.DD HH:mm`,
                  client timezone, from `BUILD_DATE` in build-info.ts), language
                  toggle, and a "Clear saved data" button that wipes localStorage
                  and reloads. Menu closes on outside click or Escape.
                  Line/Bar, VAT, Norgespris, Strømstøtte and "Selected area only" toggles
                  in the header. "Selected area only" dispatches toggleSelectedAreaOnly (store
                  state, not a dashboard signal, so the chart's _vm$ gets the new area set
                  without a stale frame) and is [disabled] in bar mode, which already shows
                  one area. While it is on with a Norwegian selected area, norwayOnly is true
                  (a single NO series), so VAT is allowed even with other countries enabled.
                  Norgespris / Strømstøtte are [disabled] when Norway is not among the
                    enabled countries (hasNorway signal) — they are Norwegian schemes, so
                    with NO off they would do nothing. Disabled, not hidden, to avoid a
                    layout jump.
                  VAT is stricter: [disabled] unless Norway is the ONLY enabled entry
                    (norwayOnly signal), and an effect switches includeVat off when that
                    stops being true. VAT applies to Norwegian areas alone, so on a mixed
                    chart it would put VAT-inclusive NO prices on the same axis as raw
                    foreign ones. SYS counts as "other" — it is an unadjusted reference.
                    The title swaps to vatMixedTitle to explain why it is unavailable.
                  All four signals are initialised from localStorage on load and
                  written back via effect() on every change (keys: 'chartMode',
                  'includeVat', 'showNorgespris', 'showStromstotte').
                  Chart controls use flex-wrap so all five buttons remain accessible
                  on narrow mobile viewports without overflow.
                  On init dispatches requestPriceData — the planner effect decides
                  which dates are actually missing. Also dispatches detectLocation if
                  localStorage has no saved area.
                  Loading state: a semi-transparent overlay spinner covers the
                  chart section; stats bar and "All hours" table fade to 40%
                  opacity (pointer-events: none) while allAreasLoading$.
                  Toast: fixed-position notification driven by the notification
                  signal (toSignal from selectNotification); auto-dismisses after
                  5 s via clearNotificationAfterDelay$ effect.
```

### Routing

Lazy-loads `DashboardComponent` at `''`. Wildcard redirects to `''`.

### Persistence

`selectedArea` is written to `localStorage` by the `persistSelectedArea$` effect and read back in the reducer's `initialState`. `selectedDate` is written to `localStorage` by the `persistSelectedDate$` effect as `{ date, savedAt }`. On load the reducer reads it back; if the entry is older than 1 hour (or missing/malformed), it resets to today.

`dateRangeDays` is written to `localStorage` by the `persistDateRangeDays$` effect and read back in the reducer's `initialState` (clamped 1–14, defaults to 1 if invalid).

`enabledCountries` is written to `localStorage` by the `persistEnabledCountries$` effect as a JSON array and read back by `hydrateCountries()` in the reducer's `initialState`, which drops unknown codes, dedupes, sorts into `COUNTRIES` order, and falls back to `DEFAULT_COUNTRIES` (`['NO']`) when the result would be empty.

`chartMode`, `includeVat`, `showNorgespris`, and `showStromstotte` are written to `localStorage` by `effect()` calls in `DashboardComponent` and read back on component init.

Every `localStorage.setItem` write in the persistence effects and `LanguageService.setLang` goes through `safeLocalStorageSet` (`src/app/utils/local-storage.ts`), which wraps the call in try/catch and no-ops on failure. Without this, a single quota-exceeded/unavailable-storage error thrown from inside an NgRx effect's `tap` permanently kills that effect's subscription for the rest of the session — persistence for that one field would silently stop working until a reload. `PriceCacheService.save()` already had its own equivalent guard; this makes the other write sites consistent with it.

Price data is cached in `localStorage` via `PriceCacheService` (key `nordpool_price_cache_v2`), one entry per date holding every area. Up to 16 days are kept.

`detectLocation` is only dispatched when `localStorage.getItem('selectedArea')` is null (first visit or cleared storage). Once the area is detected and `selectArea` fires, `persistSelectedArea$` writes it to localStorage so detection never runs again.

### Styling

CSS custom properties in `src/styles.scss`, styled after Apple's iOS grouped look (see "Apple design language" below). Dark mode default, light mode via `prefers-color-scheme: light`. The token sets live in two SCSS mixins (`dark-tokens` / `light-tokens`) included by the three-state selectors, so each palette is written once. Variables: `--color-bg` (grouped background, `#000` / `#f2f2f7`), `--color-surface` (cards, `#1c1c1e` / `#fff`), `--color-surface-2`, `--color-border` (translucent separator), `--color-text`, `--color-muted` (secondaryLabel), `--color-fill` (translucent control fill), `--color-accent` (systemBlue), `--color-accent-fill` (background for white text, ≥4.5:1), `--color-accent-text` (blue text, ≥4.5:1 — plain systemBlue is only 3.6:1 on `#f2f2f7`), `--color-low`, `--color-high`, `--color-norgespris`, `--segment-selected`, `--glass-bg` / `--glass-border` / `--glass-shadow` / `--glass-blur`, `--radius-sm|md|pill` (10 / 14 / 999px), `--ease-apple` (`cubic-bezier(.32,.72,0,1)`), `--dur-fast` / `--dur-base`, `--font-system`, `--line-drop-shadow` (dark shadow in light mode, `none` in dark mode). The `--color-*` names predate the Apple refresh and were kept so chart code reading them is untouched. Light `--color-low` / `--color-high` are darker than Apple's systemGreen/systemRed because those fail 4.5:1 as text on white.

`color-scheme` is set inside the token mixins, so native controls (date input calendar icon, select) follow the active theme, including the explicit `[data-theme]` override.

#### Apple design language

- **Two layers.** Content (cards, chart, table) is opaque `--color-surface` on `--color-bg`, with no borders. Glass (`--glass-bg` + `backdrop-filter: var(--glass-blur)`) is used **only** on the floating functional layer: the portrait sticky header, the theme/menu buttons, the hamburger menu, the area dropdown, the chart tooltip, the zoom/fullscreen buttons and the toast. Never put glass on a content card.
- **Typography** follows the iOS type scale: Large Title (2.125rem, −0.022em tracking) for the app title, Title 3 for section titles and stat values, Footnote (0.8125rem) sentence-case for labels — no uppercase + letter-spaced labels. Numbers use `tabular-nums` (no `monospace`).
- **Press feedback** is global: `button:active` scales to .96 in `styles.scss`. Rows and segments that shouldn't scale override it with `transform: none` + an opacity/fill change.
- **Hover is pointer-only.** Every `:hover` rule sits inside `@media (hover: hover)`, and a toggle's hover rule excludes its `--active` modifier (`:not(.toggle-btn--active)`). iOS Safari keeps `:hover` on the last tapped element, so an ungated hover rule that outranks the active rule made a just-selected toggle look unselected.
- **Popovers grow from their trigger** via `@starting-style` (`transform-origin` at the trigger), with `--ease-apple` — no keyframes, so they're interruptible.
- **Segmented control** (`.chart-toggle`): a single `::before` thumb slides between the two equal grid columns; `chart-toggle--bar` (bound in the dashboard template) translates it. Buttons inside don't paint their own active background.
- **Activity indicator**: `.spinner` is an 8-spoke iOS-style indicator — `repeating-conic-gradient` spokes, a ring + conic fade mask, `steps(8)` rotation.
- **Accessibility media queries** in `styles.scss`: `prefers-reduced-motion` (no transforms/animations, short cross-fades only), `prefers-reduced-transparency` (glass becomes opaque surface, no blur), `prefers-contrast: more` (opaque glass, solid borders, full-strength secondary text).
- **Safe areas**: `index.html` sets `viewport-fit=cover`; the dashboard padding, sticky header, fixed buttons and toast use `env(safe-area-inset-*)`. `theme-color` and `apple-mobile-web-app-*` meta tags make the home-screen app blend with the status bar.
- **Known deviations from Apple's HIG**, both deliberate: the in-app light/dark toggle (HIG says follow the system), and `user-scalable=no` in the viewport (needed so the chart's custom pinch-zoom isn't hijacked by page zoom).

Theme toggle: `DashboardComponent` holds a `theme` signal (`'dark' | 'light'`) initialised from the saved choice (`savedTheme()` in `src/app/utils/theme.ts`, localStorage key `'theme'`), falling back to `window.matchMedia('(prefers-color-scheme: dark)')`. `toggleTheme()` saves the choice; an inline script in `src/index.html` applies it (`data-theme` + a single `theme-color` tag, colours hard-coded to mirror `--color-bg`) before first paint. **iOS** samples the colour behind the status bar once, on load, and ignores every later change — verified for Safari tabs in the iOS 27.3 simulator against theme-color replacement, inline html/body/header backgrounds, a forced header re-layout and a `color-scheme` meta, and reported on a real iPhone for the home-screen app too (the simulator's home-screen app did follow a replaced theme-color tag; the device did not). So on iOS (`needsReloadForThemeChange()`: iPhone/iPad user agent, or a touch "Mac" for iPadOS), in a tab or a home-screen app, the toggle saves and reloads instead; prices come back from the cache. Every other platform toggles live. An `effect()` writes it to `document.documentElement` as `data-theme`, and also replaces the `<meta name="theme-color">` tags with a single one (no `media`) set to the active `--color-bg` — the `index.html` tags are keyed on the OS scheme, so without this the browser's top bar keeps the OS colour after an in-app toggle on platforms that honour theme-color live (e.g. Chrome on Android). A `matchMedia` change listener keeps the signal in sync when the OS theme changes while the app is open — on iOS by reloading, for the same status-bar reason. A system change always wins: it clears the saved in-app choice (`clearSavedTheme()`), so the app follows the OS again until the next toggle. CSS uses `:root:not([data-theme='dark'])` in the media query and explicit `:root[data-theme='light']` / `:root[data-theme='dark']` blocks to handle all three states.

### Public assets

Static files in `public/` are served at the root. Current contents:

- `favicon.svg` — SVG emoji favicon (`⚡`), works in all modern browsers
- `apple-touch-icon.png` — 180×180 PNG for iOS home screen shortcuts; generated via canvas with `actualBoundingBox` metrics to visually centre the emoji
- `favicon.ico` — legacy fallback (kept for older browsers)

## Deployment

`.github/workflows/ci.yml` — triggers on every PR to `main`. Runs two parallel jobs:

- `test`: runs `npm test --watch=false` (triggers `pretest` → `generate-env.js` → `environment.ts`)
- `build`: runs `npm run build` (triggers `prebuild` → `generate-env.js` + stamps `build-info.ts`)

Both jobs are required status checks — merging to `main` is blocked until they pass.

`src/test-setup.ts` is loaded via `setupFiles` in `angular.json`. It replaces Angular's
partial localStorage stub with a full in-memory implementation so tests that import modules
reading `localStorage` at load time (e.g. the reducer) work correctly.

`.github/workflows/deploy.yml` — triggers on push to `main` and `workflow_dispatch`.

Build step: `npm run build -- --base-href=/ng-nordpool/` (uses `npm run build` so the `prebuild` script stamps `build-info.ts` with the deploy timestamp before Angular compiles). `NORDPOOL_API_URL` is passed to the build step from a `github-pages` environment secret (the `build` job declares `environment: github-pages` so it can access it) so `generate-env.js` writes the correct URL into `environment.ts`.
Post-build: copies `index.html` → `404.html` for client-side routing on Pages.
Deploys via `actions/upload-pages-artifact` + `actions/deploy-pages`.

**Stale assets after deploy.** Pages serves `index.html` with `Cache-Control: max-age=600` and every upload replaces the whole site, so for ~10 minutes after a deploy a cached `index.html` requests hashed bundles that no longer exist (404 → blank page). Two fixes:

- `deploy.yml` carries the previous build's `*.js` / `*.css` forward: `actions/cache/restore` brings back the last build's bundles, files not already in the new build are copied in (an explicit existence test — newer coreutils make `cp -n` exit 1 on a skip, failing the step under `bash -e`), and this build's own bundles — snapshotted _before_ the merge — are saved under `pages-assets-<run_id>`. The site therefore holds at most two generations. Restore and save **must use the same `path`** (`pages-assets`): `actions/cache` folds the path into the cache version, so a different path never matches even with the same key prefix — the first version of this step made exactly that mistake.
- Runtime self-heal: an inline script in `src/index.html` catches a failed same-origin `<script>` / stylesheet / modulepreload (capture-phase `error` listener) and reloads once with a cache-busting `?v=<timestamp>`, which misses both browser and CDN cache. `withNavigationErrorHandler` in `app.config.ts` does the same for the lazy dashboard chunk's failed `import()` via `reloadForStaleAssets()` in `src/app/utils/stale-assets.ts`. Both share the `sessionStorage` key `reloadedForStaleAssets`, so a genuinely broken deploy reloads once and stops; the inline script clears the key 10 s after `load` and strips `?v=` from the URL.

Repo must be **public** for GitHub Pages on a free plan.

## Key decisions

- No third-party chart library — SVG rendered directly in the component to keep the bundle small.
- Step chart geometry: two points per hour (left + right edge at same Y) produces correct staircase without any path commands — a plain `<polyline>` is enough.
- Tooltip uses HTML (not SVG foreignObject) for easy styling. Uses `position: fixed` (not `absolute`) so it is never clipped by `overflow: hidden` on `.chart-outer`. Coordinates in `updateTooltip` are therefore viewport-relative (`clientX/clientY`); `relX/relY` are only used for slot detection and the flip threshold. `pointer-events: none` so it never blocks mouse events on the SVG.
- Tooltip flip threshold uses absolute pixels (`rect.width - 240`) rather than a percentage so it accounts for the tooltip's actual width.
- `chartMode` lives in the dashboard signal, not the store — it's purely presentational. It (along with `includeVat`, `showNorgespris`, and `showStromstotte`) is persisted to localStorage via `effect()` in the dashboard so settings survive a reload without polluting NgRx state.
- **One request per date, for every area.** `loadAllAreaPrices` calls `getDayPrices(date)`, which asks for all of `PRICE_AREAS` in a single `deliveryArea` list. This replaced an earlier split between a single-area `loadPrices` fetch and a per-country, per-area planner: the all-areas payload is only ~16× one area, and in exchange country toggles, area changes and geolocation never touch the network, and the cache, planner and reducer need no per-area bookkeeping.
- **Fetch bookkeeping records the attempt, not the result.** `getDayPrices` returns `{}` for a date the API has no data for (e.g. tomorrow before ~13:00 CET), so a presence-only check would re-request it on every date and range change forever. `attemptsByDate` stores a per-date timestamp, and `ATTEMPT_TTL_MS` (15 min) bounds the retry: day-ahead prices publish once a day around 13:00 CET, so a returning user still picks up newly published data while rapid clicking never re-hits the API. Attempts are recorded in the `loadAllAreaPrices` **reducer handler** (the timestamp rides on the action so the reducer stays pure), which also dedupes two triggers landing in the same tick. `attemptsByDate` is deliberately **not** persisted — prices survive in `PriceCacheService`, so a reload always grants a fresh retry.
- **Area colours are country hue families, not a flat hue ramp.** One hue per country with lightness steps inside multi-area countries (SE1–SE4 at 232°, DK1/DK2 at 332°), so a line's country reads from its hue and its area from the shade. 16 areas cannot be separated by hue alone, and the previously commented flat ramp collided with NO5 green and NO1 blue. `SYS` is deliberately outside the scheme — neutral grey, because it is a computed reference price rather than a market. NO1–NO5 keep their established colours — they are the primary audience and the app's recognisable identity.
- VAT, Norgespris and strømstøtte are Norwegian schemes, so `displayOre()` returns foreign areas untouched regardless of the toggles. Consolidating the three duplicated copies into `utils/pricing.ts` made that a one-line change rather than three.
- `utils/date.ts` holds two small date helpers shared across the store and components: `localISODate(d)` formats a `Date` as `YYYY-MM-DD` in local time (matching the CET/CEST timestamps in price data, unlike `toISOString()`), and `subtractDays(isoDate, days)` shifts an ISO date string back by `days` (used to compute the active date range).
- `currency=NOK` is requested for the euro-zone areas too. The API does the conversion, which keeps every line directly comparable on one axis and keeps the `ls.t().oreUnit` unit label ("øre/kWh" English / "øre/kWt" Norwegian) correct across the tooltip, stats-bar and table regardless of language.
- Price cache is keyed per date, one entry holding every area. An empty day is not cached, so an unpublished date is retried after the TTL.
- Custom dropdown instead of native `<select>` because `<option>` elements do not support opacity or colour cross-browser.
- Geolocation detection is fire-and-forget: the initial fetch runs immediately, and if detection succeeds it only dispatches `selectArea` — every area is already loaded. No loading gate needed.
- `404.html` copy pattern handles deep-link / refresh on GitHub Pages without hash routing.
- `--base-href` is only needed for the Pages build; local dev works without it.
- NgRx Store Devtools enabled in dev mode — works with the Redux DevTools browser extension.
- Y-scale bounds are snapped to the nearest 25 øre after adding a 5 øre buffer. The snap helpers guarantee the result is strictly outside the buffered value (not equal), so a data max of exactly 220 øre never produces a scale max of 225.
- Zoom uses slot-range slicing (`zoomRange` → `[startSlot, endSlot]`) rather than SVG viewBox manipulation, so the y-axis label column is never clipped. X-labels, now-line, and hourStep adapt to the visible window; y-scale is anchored to the full unsliced dataset so the axis stays fixed while zooming.
- Scroll-to-zoom uses `Math.floor(cursorSlot) - Math.floor(cursorFrac * clamped)` (not `Math.round`) for the new start slot. This provably keeps `floor(slot under cursor)` constant after each zoom step: since `cursorFrac * clamped ∈ [k, k+1)`, the resulting slot position always lands in `[floor(cursorSlot), floor(cursorSlot)+1)`.
- `zoomRange` is a `BehaviorSubject` (not a signal) in `PriceChartComponent` so the private `_vm$` combineLatest receives the new zoom synchronously within the event handler. With a signal, Angular's `toObservable` effect fires after the current CD cycle, causing an intermediate render with the old chart — visible as flicker. The view model is exposed as a `vm` signal via `toSignal(_vm$)`; `_slotCount` and `_totalSlotCount` are `computed()` values derived from it rather than writable signals mutated via `tap`.
- `ResizeObserver` in `PriceChartComponent` watches `.chart-wrapper`, not the host element, so the scrollbar (position:absolute, does not affect flow) never changes `containerH`, never triggers a `dims()` recompute, and never causes a spurious `_vm$` emission.
- Scrollbar: `position:absolute; bottom:0` inside `.chart-outer` so it overlays the card bottom without adding height. `chart-outer--zoomed` adds `padding-bottom` to reserve space for it. `touch-action:pan-x` on all three scrollbar elements (bar/track/thumb) tells iOS these elements own horizontal swipes, suppressing the app-switcher gesture. Desktop: mouse thumb drag + track click pages. Mobile: touch thumb drag + track touchstart pages; track height 20px and min-width 44px for touch targets. `mouseenter` on the scrollbar clears `hoveredSlot` to hide the tooltip.
- Touch tooltip uses a three-state anchor signal (`'above'` / `'below'` / `'center'`) instead of a boolean. On touch the tooltip appears above the fingertip; it flips to below when the touch is within ~264px of the top of the chart.
- `selectCurrentPriceInRange` is used by the stats-bar instead of `selectCurrentPrice` so the "Now" card appears whenever the now-line is visible (today within the active range), not only when `selectedDate === today`.
- `selectRangeStats` is used by the stats-bar for Min/Avg/Max so the values reflect all days in the active date range, not just the selected date.
- Norgespris is injected into the hovered slot's tooltip entries (`tooltipEntriesForSlot`, feeding the `pricesBySlot` computed) as a `TooltipEntry` (`isNorgespris: true`), at the rate for that slot's delivery date, and sorted by price value alongside the other areas, rather than always appended at the bottom. `TooltipEntry.area` is `string` (not `PriceArea`) to accommodate the `'norgespris'` key.
- Strømstøtte applies as a pre-VAT transform inside `displayOre()` rather than a separate pass, so every code path (bars, line points, y-scale min/max, tooltip) automatically uses effective prices with a single flag. The threshold line uses `--color-norgespris` (same red) since both lines are reference overlays of the same visual weight — no separate CSS variable needed.
- Multi-day prices are merged via `selectMergedAreaPrices` (selector concatenates `allAreaPricesByDate` entries for the active range). The store keyed by date avoids re-fetching already-loaded days.
- `loadAllAreaPrices$` treats both HTTP errors and null API responses (HTTP 200 with null body) the same way: dispatch `loadAllAreaPricesSuccess` with empty results + `setNotification`. The Nordpool API returns null for dates outside its ~10-day history window, not a 500.
- The country invariant lives in the **reducer**, not an effect, so state is never momentarily inconsistent for the synchronous selectors that index by `selectedArea` (`selectRangeStats`, `selectCurrentPriceInRange`, chart bar mode). The reducer refuses to disable the last country and reassigns `selectedArea` to the first area of the first remaining country in `COUNTRIES` order — deterministic, and no geography guessing.
- The chart gets its visible-area set from a **store selector inside `_vm$`**, not a signal input. Inputs reach `_vm$` through `toObservable(input)`, which emits _after_ the current CD cycle — the same flicker mechanism documented for `zoomRange` above — so an input would render one frame with the previous area set.
- `getDayPrices` filters areas with no prices from its result before returning. When the Nordpool API returns `multiAreaEntries` where every `entryPerArea` is `{}` (prices not yet published), the result is `{}` rather than `{ NO1: [], …, SYS: [] }`, so the no-data check in the effect fires correctly and the notification is shown.
- `dateLabel` in `DashboardComponent` uses `Intl.DateTimeFormat.formatRange` for multi-day ranges and `format` for single days, with locale derived from the active language signal. Returns `''` for empty/invalid dates to avoid a runtime error when the date input is cleared.
- Clearing the date input in `ControlsComponent` uses `ChangeDetectorRef.detectChanges()` to flush a CD cycle with `currentDate=''` before setting today. This is necessary in zoneless Angular (no zone.js) because `setTimeout` does not trigger change detection — Angular's `ngModel` binding only updates the DOM when it detects a value change from the previous CD run, and without the intermediate flush it sees `today → today` (no change) and leaves the input blank.
- Day label thinning uses `dayLabelStep = ceil(8 × 0.66 × labelSize / svgUnitsPerDay)` — the estimated label width in SVG units divided by the available SVG units per day. The first visible day always gets a label; subsequent ones appear every `dayLabelStep` days. This keeps labels readable at all ranges on all screen sizes without hard-coded breakpoints.
- Hour labels in multi-day mode are suppressed within `minSlotsFromBoundary` slots of any day boundary (same `8 × 0.66 × labelSize` width estimate, converted to slots). On narrow mobile this suppresses all intra-day hour labels; on desktop the clearance is small and hour labels still show normally.
- `minSlotsFromFirstBoundary` extends the clearance for bars in the first visible day by adding the clamp offset (`labelSize × 2.5 + 5`) to the normal estimate. Without this, hour labels (e.g. "12") could fall within the extended footprint of the clamped first-day label and collide with it on 2-day mobile views.
- Grid lines use `stroke: var(--color-text)` at 30% opacity with `vector-effect: non-scaling-stroke`. The original `--color-border` was invisible in dark mode (nearly identical to the surface colour); without `non-scaling-stroke`, the 1-unit stroke is scaled to ~0.25px at the 1500-wide viewBox on mobile — the same reason `.line-path` uses the same property.
- Vertical day boundary lines are rendered from the same `vm.bars` loop (one `<line>` per bar where `isDayBoundary && $index > 0`). `$index > 0` skips the first bar which sits on the y-axis. They are guarded by `@if (vm.showDayLabels)` so they never appear for single-day ranges.
- Y-axis label halo on mobile uses `paint-order: stroke fill` with `vector-effect: non-scaling-stroke` instead of a background `<rect>`. This produces a per-glyph halo that follows exact letter outlines, avoiding the visually distracting fixed-size rectangle that consumed space even for a single-digit "0" label.
