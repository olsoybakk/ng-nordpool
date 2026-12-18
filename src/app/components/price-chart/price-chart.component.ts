import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  input,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { Store } from '@ngrx/store';
import { map } from 'rxjs/operators';
import { BehaviorSubject, combineLatest } from 'rxjs';
import {
  AREA_COLORS,
  AREA_COUNTRY,
  HourlyPrice,
  PRICE_AREAS,
  PriceArea,
} from '../../models/price.model';
import { localISODate } from '../../utils/date';
import {
  selectCurrentPrice,
  selectVisibleAreas,
  selectMergedAreaPrices,
  selectSelectedArea,
  selectSelectedDate,
  selectDateRangeDays,
} from '../../store';
import { LanguageService } from '../../core/services/language.service';
import { displayOre, norgesprisOre, STROMSTOTTE_THRESHOLD, VAT_FACTOR } from '../../utils/pricing';
import { buildYTicks, clampZoomRange } from './chart-math';

export type ChartMode = 'bar' | 'line';

interface BarData {
  slot: number;
  hour: number;
  minute: number;
  timeLabel: string;
  x: number;
  slotX: number;
  barHeight: number;
  barY: number;
  isCurrent: boolean;
  priceLevel: 'low' | 'mid' | 'high';
  isDayBoundary: boolean;
  dayLabel: string;
  showDayLabel: boolean;
  showHourLabel: boolean;
}

interface PointData {
  slot: number;
  cx: number;
  cy: number;
}

interface AreaLine {
  area: PriceArea;
  color: string;
  isSelected: boolean;
  linePoints: string;
  labelX: number;
  labelY: number;
  /** False when a nearer line already claimed this slice of the right edge. */
  showLabel: boolean;
  points: PointData[];
}

export interface TooltipEntry {
  area: string;
  label: string;
  ore: number;
  color: string;
  isSelected: boolean;
  isNorgespris?: boolean;
}

const CHART_W = 1500;
const CHART_H = 380;
const PADDING = { top: 16, right: 48, bottom: 36, left: 60 };
const SLOT_COUNT = 96; // slots per day
const FULLSCREEN_OUTER = 24;
const FULLSCREEN_INNER = 12;
const DASHBOARD_H_PAD = 64;
const DASHBOARD_MAX_W = 1100;
const CARD_PAD_PX = 20;
// Below this height the dashboard leaves its fit-to-viewport layout (see the
// (max-height: 500px) queries in dashboard.component.scss) — keep in sync.
const SHORT_VIEWPORT_H = 500;
const STROMSTOTTE_THRESHOLD_INCL_VAT = STROMSTOTTE_THRESHOLD * VAT_FACTOR;

@Component({
  selector: 'app-price-chart',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './price-chart.component.html',
  styleUrl: './price-chart.component.scss',
})
export class PriceChartComponent {
  private readonly store = inject(Store);
  private readonly elementRef = inject(ElementRef);
  readonly ls = inject(LanguageService);

  chartMode = input<ChartMode>('line');
  includeVat = input(false);
  showNorgespris = input(false);
  showStromstotte = input(false);

  readonly viewBoxW = CHART_W;
  readonly chartW = CHART_W - PADDING.left - PADDING.right;
  readonly offsetX = PADDING.left;
  readonly offsetY = PADDING.top;
  protected readonly Math = Math;

  isFullscreen = signal(false);

  private readonly windowWidth = signal(window.innerWidth);
  private readonly windowHeight = signal(window.innerHeight);
  private readonly containerH = signal(0);
  private readonly dateRangeDays = toSignal(this.store.select(selectDateRangeDays), {
    initialValue: 1,
  });

  private readonly _slotCount = computed(() => this.vm()?.slotCount ?? SLOT_COUNT);
  readonly slotW = computed(() => this.chartW / this._slotCount());

  constructor() {
    const destroyRef = inject(DestroyRef);
    const onResize = () => {
      this.windowWidth.set(window.innerWidth);
      this.windowHeight.set(window.innerHeight);
    };
    window.addEventListener('resize', onResize);
    destroyRef.onDestroy(() => window.removeEventListener('resize', onResize));
    // Scrollbar drag handlers (onScrollThumbDown / onScrollThumbTouchStart) attach their own
    // window listeners for the duration of a drag; this clears whichever one is active if the
    // component is destroyed mid-drag.
    destroyRef.onDestroy(() => this._activeDragCleanup?.());

    afterNextRender(() => {
      // Observe chart-wrapper, not the host, so the scrollbar appearing/disappearing
      // below the chart never changes containerH and triggers an extra vm$ emission.
      const target =
        this.elementRef.nativeElement.querySelector('.chart-wrapper') ??
        this.elementRef.nativeElement;
      const ro = new ResizeObserver((entries) => {
        const h = entries[0]?.contentRect.height ?? 0;
        if (h > 0) this.containerH.set(h);
      });
      ro.observe(target);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  readonly dims = computed(() => {
    const ww = this.windowWidth();
    const wh = this.windowHeight();
    const ch = this.containerH();
    const mode = this.chartMode();
    const fullscreen = this.isFullscreen();
    const edge = 2 * (FULLSCREEN_OUTER + FULLSCREEN_INNER);

    const renderedW = fullscreen ? ww - edge : Math.min(DASHBOARD_MAX_W, ww) - DASHBOARD_H_PAD;

    const labelSize = Math.round((12 * CHART_W) / Math.max(renderedW, 100));
    const padBottom = Math.max(PADDING.bottom, Math.round(labelSize * 1.5));

    let h: number;
    if (fullscreen) {
      h = Math.max(200, Math.round(((wh - edge) * CHART_W) / renderedW) - PADDING.top - padBottom);
    } else if (ww < 640) {
      h = Math.max(200, Math.round((wh * 0.38 * CHART_W) / renderedW) - PADDING.top - padBottom);
    } else if (wh <= SHORT_VIEWPORT_H) {
      // Landscape phone: the chart scrolls into view on its own, so let it take most of
      // the screen height rather than the squeezed fit-to-viewport container.
      h = Math.max(200, Math.round((wh * 0.75 * CHART_W) / renderedW) - PADDING.top - padBottom);
    } else if (wh >= ww && mode === 'line') {
      // Portrait tablet: the dashboard is not in fit-to-viewport mode here, so the
      // container is content-sized and sizing from it would collapse to the minimum.
      h = Math.max(200, Math.round((wh * 0.55 * CHART_W) / renderedW) - PADDING.top - padBottom);
    } else if (ch > 0 && mode === 'line') {
      h = Math.max(
        200,
        Math.round(((ch - CARD_PAD_PX) * CHART_W) / renderedW) - PADDING.top - padBottom,
      );
    } else {
      h = CHART_H;
    }

    const chartBottomY = PADDING.top + h;
    return {
      chartH: h,
      viewBox: `0 0 ${CHART_W} ${PADDING.top + h + padBottom}`,
      bottomY: chartBottomY,
      labelSize,
      xAxisY: chartBottomY + Math.round(labelSize * 0.9),
      nowLabelY:
        labelSize > PADDING.top ? PADDING.top + Math.round(labelSize * 0.9) : PADDING.top - 3,
      axisTitleX: Math.max(12, Math.ceil(labelSize / 2) + 2),
      yLabelInside: ww <= 640,
    };
  });

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.isFullscreen()) this.isFullscreen.set(false);
  }

  @HostListener('document:click', ['$event'])
  @HostListener('document:touchstart', ['$event'])
  onDocumentOutsideTap(event: Event): void {
    if (!this.elementRef.nativeElement.contains(event.target)) {
      this.hoveredSlot.set(null);
    }
  }

  toggleFullscreen(): void {
    this.isFullscreen.update((v) => !v);
  }

  hoveredSlot = signal<number | null>(null);
  tooltipLeft = signal(0);
  tooltipTop = signal(0);
  tooltipFlip = signal(false);
  tooltipAnchor = signal<'center' | 'above' | 'below'>('center');

  // BehaviorSubject so combineLatest (vm$) receives the new value synchronously
  // within the same event handler, eliminating the intermediate render that causes flicker.
  private readonly _zoomRange$ = new BehaviorSubject<[number, number] | null>(null);
  readonly zoomRange = toSignal(this._zoomRange$, {
    initialValue: null as [number, number] | null,
  });

  private readonly _totalSlotCount = computed(() => this.vm()?.totalSlotCount ?? SLOT_COUNT);
  private _pinchState: { dist: number; range: [number, number]; centerSlot: number } | null = null;
  private _scrollDragState: {
    startX: number;
    startRange: [number, number];
    trackW: number;
  } | null = null;
  private _activeDragCleanup: (() => void) | null = null;

  readonly scrollThumbLeft = computed(() => {
    const zoom = this.zoomRange();
    return zoom ? (zoom[0] / this._totalSlotCount()) * 100 : 0;
  });

  readonly scrollThumbWidth = computed(() => {
    const zoom = this.zoomRange();
    return zoom ? ((zoom[1] - zoom[0] + 1) / this._totalSlotCount()) * 100 : 100;
  });

  private readonly _vm$ = combineLatest([
    this.store.select(selectCurrentPrice),
    this.store.select(selectMergedAreaPrices),
    this.store.select(selectSelectedArea),
    this.store.select(selectSelectedDate),
    this.store.select(selectDateRangeDays),
    // A store selector rather than a signal input: toObservable(input) emits after the
    // current CD cycle, which would render one frame with the previous area set.
    // Enabled countries' areas, or only the selected one when selectedAreaOnly is on.
    this.store.select(selectVisibleAreas),
    toObservable(this.dims),
    toObservable(this.includeVat),
    toObservable(this.showNorgespris),
    toObservable(this.showStromstotte),
    this._zoomRange$,
  ]).pipe(
    map(
      ([
        current,
        mergedAreaPrices,
        selectedArea,
        selectedDate,
        dateRangeDays,
        visibleAreas,
        dims,
        includeVat,
        showNorgespris,
        showStromstotte,
        zoom,
      ]) =>
        this.buildViewModel(
          current,
          mergedAreaPrices,
          selectedArea,
          selectedDate,
          dateRangeDays,
          visibleAreas as PriceArea[],
          dims,
          includeVat,
          showNorgespris as boolean,
          showStromstotte as boolean,
          zoom as [number, number] | null,
        ),
    ),
  );
  readonly vm = toSignal(this._vm$);

  // Tooltip rows for the hovered slot only, recomputed lazily instead of eagerly for every
  // slot in buildViewModel (which reran on every zoom tick/resize even though only one slot's
  // worth of rows is ever rendered).
  readonly pricesBySlot = computed<TooltipEntry[]>(() => {
    const v = this.vm();
    const slot = this.hoveredSlot();
    if (!v || slot == null) return [];
    return this.tooltipEntriesForSlot(
      v.areaEntries,
      slot,
      v.selectedArea,
      v.includeVat,
      v.showStromstotte,
      this.chartMode() === 'bar' ? v.showNorgesprisBar : v.showNorgesprisLine,
    );
  });

  private tooltipEntriesForSlot(
    areaEntries: { area: PriceArea; hourlyPrices: HourlyPrice[] }[],
    slot: number,
    selectedArea: PriceArea,
    includeVat: boolean,
    showStromstotte: boolean,
    showNorgespris: boolean,
  ): TooltipEntry[] {
    const entries: TooltipEntry[] = areaEntries
      .filter(({ hourlyPrices }) => hourlyPrices[slot] != null)
      .map(({ area, hourlyPrices }) => ({
        area,
        label: PRICE_AREAS.find((p) => p.value === area)?.label ?? area,
        ore: displayOre(area, hourlyPrices[slot].ore_per_kWh, includeVat, showStromstotte),
        color: AREA_COLORS[area],
        isSelected: area === selectedArea,
      }))
      .sort((a, b) => b.ore - a.ore);

    // Norgespris depends on the slot's delivery date (the rate changes at New Year).
    const slotStart = areaEntries.find((e) => e.hourlyPrices[slot] != null)?.hourlyPrices[slot]
      .time_start;
    if (showNorgespris && slotStart) {
      const norgesprisDisplayOre = norgesprisOre(slotStart, includeVat);
      const nEntry: TooltipEntry = {
        area: 'norgespris',
        label: 'Norgespris',
        ore: norgesprisDisplayOre,
        color: 'var(--color-norgespris)',
        isSelected: false,
        isNorgespris: true,
      };
      const idx = entries.findIndex((e) => e.ore < norgesprisDisplayOre);
      if (idx === -1) entries.push(nEntry);
      else entries.splice(idx, 0, nEntry);
    }

    return entries;
  }

  onMouseMove(event: MouseEvent): void {
    this.updateTooltip(event.currentTarget as SVGSVGElement, event.clientX, event.clientY, false);
  }

  onTouchStart(event: TouchEvent): void {
    if (event.touches.length !== 2) return;
    event.preventDefault();
    const dist = this.pinchDist(event.touches);
    const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    const centerClientX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
    const svgX = (centerClientX - rect.left) * (CHART_W / rect.width);
    const zoom = this._zoomRange$.getValue();
    const total = this._totalSlotCount();
    const [zs, ze] = zoom ?? [0, total - 1];
    const visGap = this.chartW / (ze - zs + 1);
    const centerSlot = zs + (svgX - this.offsetX) / visGap;
    this._pinchState = { dist, range: zoom ?? [0, total - 1], centerSlot };
  }

  onTouchMove(event: TouchEvent): void {
    if (event.touches.length === 2) {
      event.preventDefault();
      this.hoveredSlot.set(null);
      if (!this._pinchState) return;
      const dist = this.pinchDist(event.touches);
      const scale = dist / this._pinchState.dist;
      const total = this._totalSlotCount();
      const initVisible = this._pinchState.range[1] - this._pinchState.range[0] + 1;
      const newVisible = Math.round(initVisible / scale);
      const clamped = Math.min(total, Math.max(8, newVisible));
      if (clamped >= total) {
        this._zoomRange$.next(null);
      } else {
        const center = this._pinchState.centerSlot;
        const centerFrac = (center - this._pinchState.range[0]) / initVisible;
        this._zoomRange$.next(clampZoomRange(center, centerFrac, clamped, total));
      }
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    event.preventDefault();
    this.updateTooltip(event.currentTarget as SVGSVGElement, touch.clientX, touch.clientY, true);
  }

  onTouchEnd(event: TouchEvent): void {
    if (event.touches.length < 2) this._pinchState = null;
    if (event.touches.length === 0) this.hoveredSlot.set(null);
  }

  resetZoom(): void {
    this._zoomRange$.next(null);
  }

  onScrollThumbDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const track = (event.currentTarget as HTMLElement).parentElement!;
    this._scrollDragState = {
      startX: event.clientX,
      startRange: this._zoomRange$.getValue()!,
      trackW: track.getBoundingClientRect().width,
    };
    const onMove = (e: MouseEvent) => {
      if (!this._scrollDragState) return;
      const { startX, startRange, trackW } = this._scrollDragState;
      const total = this._totalSlotCount();
      const visible = startRange[1] - startRange[0] + 1;
      const slotDelta = Math.round(((e.clientX - startX) / trackW) * total);
      let start = startRange[0] + slotDelta;
      let end = start + visible - 1;
      if (start < 0) {
        start = 0;
        end = visible - 1;
      }
      if (end >= total) {
        end = total - 1;
        start = total - visible;
      }
      this._zoomRange$.next([start, end]);
    };
    const onUp = () => {
      this._scrollDragState = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this._activeDragCleanup = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    this._activeDragCleanup = onUp;
  }

  onScrollTrackDown(event: MouseEvent): void {
    const track = event.currentTarget as HTMLElement;
    const rect = track.getBoundingClientRect();
    const clickFrac = (event.clientX - rect.left) / rect.width;
    const total = this._totalSlotCount();
    const zoom = this._zoomRange$.getValue();
    if (!zoom) return;
    const [zs, ze] = zoom;
    const visible = ze - zs + 1;
    const clickSlot = clickFrac * total;
    let start: number;
    if (clickSlot < zs) {
      start = Math.max(0, zs - visible);
    } else {
      start = Math.min(total - visible, ze + 1);
    }
    this._zoomRange$.next([start, start + visible - 1]);
  }

  onScrollThumbTouchStart(event: TouchEvent): void {
    if (event.touches.length !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    const touch = event.touches[0];
    const track = (event.currentTarget as HTMLElement).parentElement!;
    this._scrollDragState = {
      startX: touch.clientX,
      startRange: this._zoomRange$.getValue()!,
      trackW: track.getBoundingClientRect().width,
    };
    const onMove = (e: TouchEvent) => {
      if (!this._scrollDragState || e.touches.length !== 1) return;
      const { startX, startRange, trackW } = this._scrollDragState;
      const total = this._totalSlotCount();
      const visible = startRange[1] - startRange[0] + 1;
      const slotDelta = Math.round(((e.touches[0].clientX - startX) / trackW) * total);
      let start = startRange[0] + slotDelta;
      let end = start + visible - 1;
      if (start < 0) {
        start = 0;
        end = visible - 1;
      }
      if (end >= total) {
        end = total - 1;
        start = total - visible;
      }
      this._zoomRange$.next([start, end]);
    };
    const onEnd = () => {
      this._scrollDragState = null;
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      this._activeDragCleanup = null;
    };
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    this._activeDragCleanup = onEnd;
  }

  onScrollTrackTouchStart(event: TouchEvent): void {
    const track = event.currentTarget as HTMLElement;
    const touch = event.touches[0];
    const rect = track.getBoundingClientRect();
    const clickFrac = (touch.clientX - rect.left) / rect.width;
    const total = this._totalSlotCount();
    const zoom = this._zoomRange$.getValue();
    if (!zoom) return;
    const [zs, ze] = zoom;
    const visible = ze - zs + 1;
    const clickSlot = clickFrac * total;
    let start: number;
    if (clickSlot < zs) {
      start = Math.max(0, zs - visible);
    } else {
      start = Math.min(total - visible, ze + 1);
    }
    this._zoomRange$.next([start, start + visible - 1]);
  }

  private pinchDist(touches: TouchList): number {
    return Math.hypot(
      touches[1].clientX - touches[0].clientX,
      touches[1].clientY - touches[0].clientY,
    );
  }

  private updateTooltip(
    svg: SVGSVGElement,
    clientX: number,
    clientY: number,
    isTouch: boolean,
  ): void {
    const rect = svg.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;

    const svgX = relX * (this.viewBoxW / rect.width);
    const slot = Math.floor((svgX - this.offsetX) / this.slotW());

    const slotCount = this._slotCount();
    if (slot >= 0 && slot < slotCount) {
      this.hoveredSlot.set(slot);

      // Tooltip is position:fixed so coordinates are viewport-relative.
      // relX/relY are only used for slot detection and flip threshold.
      const TOOLTIP_W = 300;
      const flip = clientX > window.innerWidth - TOOLTIP_W;
      this.tooltipFlip.set(flip);
      this.tooltipLeft.set(
        flip ? Math.max(TOOLTIP_W, clientX) : Math.min(clientX, window.innerWidth - TOOLTIP_W),
      );

      // Line mode lists one row per visible area, so the height has to follow the row count
      // rather than the 5-area assumption it was originally tuned for. Capped at 70vh, which
      // is where the CSS starts scrolling the list.
      const ROW_H = 20;
      const CHROME_H = 44; // header (time / date) + padding
      const rows = this.pricesBySlot().length;
      const HALF_H =
        this.chartMode() === 'bar'
          ? 35
          : Math.min(Math.max(rows * ROW_H + CHROME_H, 60), window.innerHeight * 0.7) / 2;
      const tooltipH = HALF_H * 2;
      if (isTouch) {
        // Anchor based on viewport space (clientY), not SVG-relative position.
        // Prefer 'above' (user said overlapping content above the chart is fine);
        // fall back to 'below' only when too close to the top of the viewport.
        // Clamp 'below' so the tooltip never exits the viewport bottom.
        const hasSpaceAbove = clientY >= tooltipH + 44;
        const anchor = hasSpaceAbove ? 'above' : 'below';
        this.tooltipAnchor.set(anchor);
        const top =
          anchor === 'below' ? Math.min(clientY, window.innerHeight - tooltipH - 44) : clientY;
        this.tooltipTop.set(top);
      } else {
        this.tooltipAnchor.set('center');
        this.tooltipTop.set(Math.max(HALF_H, Math.min(clientY, window.innerHeight - HALF_H)));
      }
    } else {
      this.hoveredSlot.set(null);
    }
  }

  onMouseLeave(): void {
    this.hoveredSlot.set(null);
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.hoveredSlot.set(null);
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const svgX = (event.clientX - rect.left) * (CHART_W / rect.width);

    const total = this._totalSlotCount();
    const zoom = this._zoomRange$.getValue();
    const [zs, ze] = zoom ?? [0, total - 1];
    const visible = ze - zs + 1;

    // Scale zoom by delta magnitude so trackpad feels smooth and mouse wheel snaps.
    const factor = Math.pow(1.003, event.deltaY);
    const newVisible = Math.round(visible * factor);
    const clamped = Math.min(total, Math.max(8, newVisible));

    if (clamped >= total) {
      this._zoomRange$.next(null);
      return;
    }

    const visGap = this.chartW / visible;
    const cursorSlot = zs + (svgX - this.offsetX) / visGap;
    const cursorFrac = (cursorSlot - zs) / visible;
    this._zoomRange$.next(clampZoomRange(cursorSlot, cursorFrac, clamped, total));
  }

  private buildViewModel(
    current: HourlyPrice | null,
    allAreaPrices: Partial<Record<PriceArea, HourlyPrice[]>>,
    selectedArea: PriceArea,
    selectedDate: string,
    dateRangeDays: number,
    visibleAreas: PriceArea[],
    {
      chartH,
      bottomY,
      labelSize,
      yLabelInside,
    }: { chartH: number; bottomY: number; labelSize: number; yLabelInside: boolean },
    includeVat: boolean,
    showNorgespris: boolean,
    showStromstotte: boolean,
    zoom: [number, number] | null,
  ) {
    const allBarPrices = allAreaPrices[selectedArea] ?? [];
    if (!allBarPrices.length) return null;

    const snapFloor25 = (v: number) => {
      const s = Math.floor(v / 25) * 25;
      return s < v ? s : s - 25;
    };
    const snapCeil25 = (v: number) => {
      const s = Math.ceil(v / 25) * 25;
      return s > v ? s : s + 25;
    };

    const totalSlotCount = allBarPrices.length;
    const zStart = Math.max(0, zoom ? zoom[0] : 0);
    const zEnd = Math.min(totalSlotCount - 1, zoom ? zoom[1] : totalSlotCount - 1);
    const barPrices = allBarPrices.slice(zStart, zEnd + 1);
    const slotCount = barPrices.length;
    if (!slotCount) return null;

    const gap = this.chartW / slotCount;
    const barW = gap * 0.8;

    // Reference line values in the display unit. Both y-scales include them, otherwise a line
    // outside the data range would be clamped to the chart edge and read as the wrong price
    // (e.g. Norgespris at 40 øre drawn on a 100 øre bottom edge). Taken from the full dataset
    // so the axis stays fixed while zooming.
    const stromstotteThresholdOre = showStromstotte
      ? includeVat
        ? STROMSTOTTE_THRESHOLD_INCL_VAT
        : STROMSTOTTE_THRESHOLD
      : null;
    // Norgespris and strømstøtte are Norwegian schemes: their lines only make sense next to a
    // Norwegian series. Bar mode shows the selected area; line mode the visible areas. Gated
    // here rather than in the dashboard so it changes in the same tick as the area set.
    const barIsNorwegian = AREA_COUNTRY[selectedArea] === 'NO';
    const lineHasNorway = visibleAreas.some((a) => AREA_COUNTRY[a] === 'NO');
    const norgesprisValues = showNorgespris
      ? [...new Set(allBarPrices.map((p) => p.time_start.slice(0, 10)))].map((day) =>
          norgesprisOre(day, includeVat),
        )
      : [];
    const referenceValuesFor = (norwegian: boolean): number[] =>
      norwegian
        ? [
            ...(stromstotteThresholdOre !== null ? [stromstotteThresholdOre] : []),
            ...norgesprisValues,
          ]
        : [];
    const barReferenceValues = referenceValuesFor(barIsNorwegian);
    const lineReferenceValues = referenceValuesFor(lineHasNorway);

    // Bar chart: single area — scale from full dataset so y-axis stays fixed while zooming
    const allSingleValues = allBarPrices.map((p) =>
      displayOre(selectedArea, p.ore_per_kWh, includeVat, showStromstotte),
    );
    const dataMin = Math.min(...allSingleValues);
    const dataMax = Math.max(...allSingleValues);
    const singleMin = snapFloor25(Math.min(dataMin, ...barReferenceValues) - 5);
    const singleMax = snapCeil25(Math.max(dataMax, ...barReferenceValues) + 5);
    const singleRange = singleMax - singleMin || 1;

    const visibleHours = slotCount / 4;
    const baseHourStep =
      dateRangeDays === 1 ? 3 : dateRangeDays <= 3 ? 6 : dateRangeDays <= 7 ? 12 : 24;
    const hourStep = visibleHours <= 6 ? 1 : visibleHours <= 12 ? 2 : baseHourStep;
    const showDayLabels = dateRangeDays > 1;
    const slotsPerDay = SLOT_COUNT; // 96

    // Estimate how many slots wide a day label ("søn. 17.") spans.
    // dayLabelStep: only show every Nth day boundary so labels never overlap each other.
    // minSlotsFromBoundary: suppress hour labels within that slot-distance of any boundary.
    const approxDayLabelWidthSvg = 8 * 0.66 * labelSize;
    const svgUnitsPerDay = this.chartW / dateRangeDays;
    const dayLabelStep = showDayLabels
      ? Math.max(1, Math.ceil(approxDayLabelWidthSvg / svgUnitsPerDay))
      : 1;
    const firstDayIndex = Math.floor(zStart / slotsPerDay);
    const minSlotsFromBoundary = showDayLabels
      ? Math.ceil(approxDayLabelWidthSvg / (this.chartW / slotCount))
      : 0;
    // On mobile (yLabelInside) the first visible day label is clamped right by
    // (labelSize * 2.5 + 5) SVG units, so hour labels in that extended region
    // must also be suppressed — otherwise they collide with the clamped label.
    const clampOffsetSvg = yLabelInside && showDayLabels ? labelSize * 2.5 + 5 : 0;
    const minSlotsFromFirstBoundary = showDayLabels
      ? Math.ceil((approxDayLabelWidthSvg + clampOffsetSvg) / (this.chartW / slotCount))
      : 0;

    const bars: BarData[] = barPrices.map((p, i) => {
      const ore = allSingleValues[zStart + i];
      const normalised = (ore - singleMin) / singleRange;
      const barH = Math.max(2, normalised * chartH);
      // Colour tertiles come from the prices alone, so showing a reference line (which can
      // widen the scale) never recolours the bars.
      const third = (dataMax - dataMin) / 3;
      let priceLevel: 'low' | 'mid' | 'high';
      if (ore <= dataMin + third) priceLevel = 'low';
      else if (ore <= dataMin + 2 * third) priceLevel = 'mid';
      else priceLevel = 'high';

      const d = new Date(p.time_start);
      const absoluteSlot = zStart + i;
      const isDayBoundary = absoluteSlot % slotsPerDay === 0;
      const dayIndex = Math.floor(absoluteSlot / slotsPerDay);
      const dayLabel = isDayBoundary
        ? d.toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric' })
        : '';
      const showDayLabel = isDayBoundary && (dayIndex - firstDayIndex) % dayLabelStep === 0;
      const hr = d.getHours();
      const mn = d.getMinutes();
      const slotsIntoBoundary = absoluteSlot % slotsPerDay;
      const slotsToNextBoundary = slotsPerDay - slotsIntoBoundary;
      const minSlotsAfterPrevBoundary =
        dayIndex === firstDayIndex ? minSlotsFromFirstBoundary : minSlotsFromBoundary;
      const showHourLabel =
        mn === 0 &&
        hr % hourStep === 0 &&
        !isDayBoundary &&
        slotsIntoBoundary > minSlotsAfterPrevBoundary &&
        slotsToNextBoundary > minSlotsFromBoundary;

      return {
        slot: i,
        hour: hr,
        minute: mn,
        timeLabel: hr.toString().padStart(2, '0'),
        x: this.offsetX + i * gap + gap * 0.1,
        slotX: this.offsetX + i * gap,
        barHeight: barH,
        barY: this.offsetY + chartH - barH,
        isCurrent: current != null && p.time_start === current.time_start,
        priceLevel,
        isDayBoundary,
        dayLabel,
        showDayLabel,
        showHourLabel,
      };
    });

    const yTicks = buildYTicks(singleMin, singleMax, chartH, this.offsetY, labelSize);

    // Line chart: visible areas (enabled countries, or the selected area only), visible slots
    const areaEntries = visibleAreas
      .map((value) => ({
        area: value,
        hourlyPrices: (allAreaPrices[value] ?? []).slice(zStart, zEnd + 1),
      }))
      .filter((e) => e.hourlyPrices.length > 0);

    // Line chart: scale from full dataset so y-axis stays fixed while zooming. Only the
    // visible areas count — a hidden country must not stretch the axis.
    let rawMultiMin = Math.min(Infinity, ...lineReferenceValues),
      rawMultiMax = Math.max(-Infinity, ...lineReferenceValues);
    for (const area of visibleAreas) {
      for (const p of allAreaPrices[area] ?? []) {
        const v = displayOre(area, p.ore_per_kWh, includeVat, showStromstotte);
        if (v < rawMultiMin) rawMultiMin = v;
        if (v > rawMultiMax) rawMultiMax = v;
      }
    }
    const multiMin = snapFloor25(rawMultiMin - 5);
    const multiMax = snapCeil25(rawMultiMax + 5);
    const multiRange = multiMax - multiMin || 1;
    const toYMulti = (v: number) => this.offsetY + chartH - ((v - multiMin) / multiRange) * chartH;

    const areaLines: AreaLine[] = areaEntries.map(({ area, hourlyPrices }) => {
      const stepPairs: string[] = [];
      const pts: PointData[] = [];
      let lastOre = 0;

      hourlyPrices.forEach((p, i) => {
        const ore = displayOre(area, p.ore_per_kWh, includeVat, showStromstotte);
        lastOre = ore;
        const x1 = this.offsetX + i * gap;
        const x2 = this.offsetX + (i + 1) * gap;
        const y = toYMulti(ore);
        stepPairs.push(`${x1},${y}`, `${x2},${y}`);
        if (current != null && p.time_start === current.time_start) {
          pts.push({ slot: i, cx: x1, cy: y });
        }
      });

      const rawLabelX = this.offsetX + hourlyPrices.length * gap + 4;
      const maxLabelX = CHART_W - Math.round(labelSize * 1.8) - 4;
      return {
        area,
        color: AREA_COLORS[area],
        isSelected: area === selectedArea,
        linePoints: stepPairs.join(' '),
        labelX: Math.min(rawLabelX, maxLabelX),
        labelY: toYMulti(lastOre) + 4,
        showLabel: true,
        points: pts,
      };
    });

    // With every country enabled there are 20 labels stacked on the right edge, so keep only
    // the ones that clear their neighbour. The selected area is placed first and so always
    // survives; the rest are resolved top-down.
    const minLabelGap = labelSize * 1.1;
    const claimed: number[] = [];
    for (const line of [...areaLines].sort(
      (a, b) => (a.isSelected ? 0 : 1) - (b.isSelected ? 0 : 1) || a.labelY - b.labelY,
    )) {
      if (claimed.some((y) => Math.abs(y - line.labelY) < minLabelGap)) {
        line.showLabel = false;
      } else {
        claimed.push(line.labelY);
      }
    }

    areaLines.sort((a, b) => (a.isSelected ? 1 : 0) - (b.isSelected ? 1 : 0));

    const multiTicks = buildYTicks(multiMin, multiMax, chartH, this.offsetY, labelSize);

    const fmtTime = (s: string) => {
      const d = new Date(s);
      return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    };
    const slotTimes = barPrices.map((p) => {
      const d = new Date(p.time_start);
      return {
        start: fmtTime(p.time_start),
        end: fmtTime(p.time_end),
        date:
          dateRangeDays > 1
            ? d.toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'short' })
            : null,
      };
    });

    // "Now" line: compute absolute slot fraction, then map to visible x
    const todayISO = localISODate();
    let nowAbsoluteSlotFrac: number | null = null;
    if (dateRangeDays === 1 && selectedDate === todayISO) {
      const now = new Date();
      nowAbsoluteSlotFrac = (now.getHours() + now.getMinutes() / 60) * 4;
    } else if (dateRangeDays > 1) {
      const oldestDate = new Date(selectedDate + 'T12:00:00');
      oldestDate.setDate(oldestDate.getDate() - (dateRangeDays - 1));
      const oldest = oldestDate.toISOString().slice(0, 10);
      if (oldest <= todayISO && todayISO <= selectedDate) {
        const dayOffset = Math.round(
          (new Date(todayISO + 'T12:00:00').getTime() - new Date(oldest + 'T12:00:00').getTime()) /
            86400000,
        );
        const now = new Date();
        nowAbsoluteSlotFrac =
          dayOffset * slotsPerDay + (now.getHours() + now.getMinutes() / 60) * 4;
      }
    }

    let nowLineX: number | null = null;
    if (
      nowAbsoluteSlotFrac !== null &&
      nowAbsoluteSlotFrac >= zStart &&
      nowAbsoluteSlotFrac <= zEnd + 1
    ) {
      nowLineX = this.offsetX + (nowAbsoluteSlotFrac - zStart) * gap;
    }

    const clampY = (y: number) => Math.max(this.offsetY, Math.min(bottomY, y));
    const toYSingle = (v: number) =>
      this.offsetY + chartH - ((v - singleMin) / singleRange) * chartH;
    // Norgespris is a step line: the rate is per delivery date, so a range spanning New Year
    // steps at midnight. Only the points where the rate changes (plus both ends) are emitted.
    const norgesprisStep = (toY: (v: number) => number, norwegian: boolean) => {
      if (!showNorgespris || !norwegian) return null;
      const pts: string[] = [];
      let prev: number | null = null;
      let lastY = 0;
      barPrices.forEach((p, i) => {
        const ore = norgesprisOre(p.time_start, includeVat);
        if (ore === prev) return;
        const x = this.offsetX + i * gap;
        const y = clampY(toY(ore));
        if (prev !== null) pts.push(`${x},${lastY}`);
        pts.push(`${x},${y}`);
        prev = ore;
        lastY = y;
      });
      pts.push(`${this.offsetX + slotCount * gap},${lastY}`);
      return { points: pts.join(' '), labelY: lastY };
    };
    const norgesprisBar = norgesprisStep(toYSingle, barIsNorwegian);
    const norgesprisLine = norgesprisStep(toYMulti, lineHasNorway);
    const stromstotteBarY =
      stromstotteThresholdOre !== null && barIsNorwegian
        ? clampY(toYSingle(stromstotteThresholdOre))
        : null;
    const stromstotteLineY =
      stromstotteThresholdOre !== null && lineHasNorway
        ? clampY(toYMulti(stromstotteThresholdOre))
        : null;

    return {
      bars,
      barW,
      yTicks,
      areaLines,
      multiTicks,
      // Kept for the lazy pricesBySlot computed below, rather than eagerly building tooltip
      // rows for every slot on every zoom/resize when only the hovered slot is ever shown.
      areaEntries,
      selectedArea,
      includeVat,
      showStromstotte,
      showNorgesprisBar: showNorgespris && barIsNorwegian,
      showNorgesprisLine: showNorgespris && lineHasNorway,
      slotTimes,
      nowLineX,
      slotCount,
      totalSlotCount,
      hourStep,
      showDayLabels,
      norgesprisBar,
      norgesprisLine,
      stromstotteBarY,
      stromstotteLineY,
    };
  }

  trackByArea(_: number, line: AreaLine) {
    return line.area;
  }
  trackByAreaEntry(_: number, entry: TooltipEntry) {
    return entry.area;
  }
}
