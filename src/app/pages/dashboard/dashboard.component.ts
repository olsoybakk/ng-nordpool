import {
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Store } from '@ngrx/store';
import { ControlsComponent } from '../../components/controls/controls.component';
import { StatsBarComponent } from '../../components/stats-bar/stats-bar.component';
import { PriceChartComponent, ChartMode } from '../../components/price-chart/price-chart.component';
import { PriceTableComponent } from '../../components/price-table/price-table.component';
import { CountryTogglesComponent } from '../../components/country-toggles/country-toggles.component';
import {
  selectError,
  selectAllAreasLoading,
  selectSelectedDate,
  selectDateRangeDays,
  selectNotification,
  selectEnabledCountries,
  selectSelectedArea,
  selectSelectedAreaOnly,
} from '../../store';
import { detectLocation, requestPriceData, toggleSelectedAreaOnly } from '../../store';
import { LanguageService } from '../../core/services/language.service';
import { AREA_COUNTRY, CountryCode, PriceArea } from '../../models/price.model';
import { BUILD_DATE } from '../../../environments/build-info';
import { norgesprisOre } from '../../utils/pricing';
import { localISODate } from '../../utils/date';
import { safeLocalStorageSet } from '../../utils/local-storage';
import {
  THEME_KEY,
  Theme,
  clearSavedTheme,
  needsReloadForThemeChange,
  savedTheme,
} from '../../utils/theme';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    ControlsComponent,
    StatsBarComponent,
    PriceChartComponent,
    PriceTableComponent,
    CountryTogglesComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly store = inject(Store);
  readonly ls = inject(LanguageService);
  readonly buildDate = (() => {
    if (!BUILD_DATE) return '';
    const d = new Date(BUILD_DATE);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  })();

  allAreasLoading$ = this.store.select(selectAllAreasLoading);
  error$ = this.store.select(selectError);
  dateRangeDays$ = this.store.select(selectDateRangeDays);
  notification = toSignal(this.store.select(selectNotification), { initialValue: null });

  private readonly selectedDate = toSignal(this.store.select(selectSelectedDate), {
    initialValue: new Date().toISOString().slice(0, 10),
  });
  private readonly dateRangeDays = toSignal(this.store.select(selectDateRangeDays), {
    initialValue: 1,
  });

  readonly dateLabel = computed(() => {
    const dateStr = this.selectedDate();
    if (!dateStr) return '';
    const end = new Date(dateStr + 'T12:00:00');
    if (isNaN(end.getTime())) return '';
    const locale = this.ls.lang() === 'nb' ? 'nb-NO' : 'en-GB';
    const days = this.dateRangeDays();
    const fmt = { day: 'numeric', month: 'long', year: 'numeric' } as const;
    if (days <= 1) return new Intl.DateTimeFormat(locale, fmt).format(end);
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    return new Intl.DateTimeFormat(locale, fmt).formatRange(start, end);
  });

  /** The toggle's title shows the Norgespris rate in force on the selected date. */
  readonly norgesprisTitle = computed(() =>
    this.ls
      .t()
      .norgesprisTitle.replace(
        '{ore}',
        String(norgesprisOre(this.selectedDate() || localISODate(new Date()), false)),
      ),
  );

  private readonly enabledCountries = toSignal(this.store.select(selectEnabledCountries), {
    initialValue: [] as CountryCode[],
  });

  /**
   * VAT, Norgespris and strømstøtte are Norwegian schemes, so with Norway switched off the
   * three toggles would sit there doing nothing. Disabled rather than hidden to avoid a
   * layout jump.
   */
  readonly hasNorway = computed(() => this.enabledCountries().includes('NO'));

  /**
   * VAT is only offered when Norway is the *only* thing on the chart. It applies to Norwegian
   * areas alone, so alongside any other series it would put VAT-inclusive Norwegian prices on
   * the same axis as raw foreign ones — a comparison that looks valid and isn't. SYS counts as
   * "other" here: it is an unadjusted reference price, not a Norwegian market.
   * With "selected area only" on, the chart shows a single series, so a Norwegian selected
   * area is enough regardless of which other countries are enabled.
   */
  readonly norwayOnly = computed(() => {
    if (this.selectedAreaOnly() && AREA_COUNTRY[this.selectedArea()] === 'NO') return true;
    const enabled = this.enabledCountries();
    return enabled.length === 1 && enabled[0] === 'NO';
  });

  /** Line mode draws only the selected area. Store state so the chart updates without a stale frame. */
  readonly selectedAreaOnly = toSignal(this.store.select(selectSelectedAreaOnly), {
    initialValue: false,
  });
  private readonly selectedArea = toSignal(this.store.select(selectSelectedArea), {
    initialValue: 'NO1' as PriceArea,
  });

  menuOpen = signal(false);
  chartMode = signal<ChartMode>((localStorage.getItem('chartMode') as ChartMode | null) ?? 'line');
  // Falls back to the pre-rename 'includeTax' key so existing users keep their setting.
  includeVat = signal(
    (localStorage.getItem('includeVat') ?? localStorage.getItem('includeTax')) === 'true',
  );
  showNorgespris = signal(localStorage.getItem('showNorgespris') === 'true');
  showStromstotte = signal(localStorage.getItem('showStromstotte') === 'true');
  // The last choice from the toggle wins over the OS scheme, until the OS scheme next changes
  // (onSystemChange clears it). index.html applies the same
  // saved choice before first paint, so an iOS Safari tab samples the right status-bar colour.
  theme = signal<Theme>(
    savedTheme() ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );

  constructor() {
    effect(() => {
      const root = document.documentElement;
      root.setAttribute('data-theme', this.theme());
      // The theme-color tags in index.html are keyed on the OS scheme, so without this the
      // browser's top bar keeps the OS colour after an in-app toggle (iOS ignores any change
      // after load, so toggleTheme reloads there instead). Reading --color-bg keeps the token
      // the single source of truth.
      const bg = getComputedStyle(root).getPropertyValue('--color-bg').trim();
      if (bg) {
        document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
        const meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = bg;
        document.head.appendChild(meta);
      }
    });
    effect(() => {
      localStorage.setItem('chartMode', this.chartMode());
    });
    effect(() => {
      localStorage.setItem('includeVat', String(this.includeVat()));
      localStorage.removeItem('includeTax');
    });
    // Adding a second country while VAT is on would otherwise leave a mixed chart. Switch it
    // off rather than just greying out the button, so what's drawn always matches the toggle.
    // Converges after one pass: the write only happens while includeVat is still true.
    effect(() => {
      if (!this.norwayOnly() && this.includeVat()) this.includeVat.set(false);
    });
    effect(() => {
      localStorage.setItem('showNorgespris', String(this.showNorgespris()));
    });
    effect(() => {
      localStorage.setItem('showStromstotte', String(this.showStromstotte()));
    });

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    // A system dark/light change always wins: it drops the saved in-app choice and follows the
    // OS — on iOS by reloading, for the same status-bar reason as toggleTheme().
    const onSystemChange = (e: MediaQueryListEvent) => {
      clearSavedTheme();
      if (needsReloadForThemeChange()) {
        location.reload();
        return;
      }
      this.theme.set(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onSystemChange);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', onSystemChange));
  }

  ngOnInit(): void {
    if (!localStorage.getItem('selectedArea')) {
      this.store.dispatch(detectLocation());
    }
    // The planner effect works out which dates are actually missing.
    this.store.dispatch(requestPriceData());
  }

  setChartMode(mode: ChartMode): void {
    this.chartMode.set(mode);
  }

  toggleTheme(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    safeLocalStorageSet(THEME_KEY, next);
    // iOS only samples the status-bar colour on load; prices reload from cache.
    if (needsReloadForThemeChange()) {
      location.reload();
      return;
    }
    this.theme.set(next);
  }

  toggleVat(): void {
    this.includeVat.update((v) => !v);
  }

  toggleSelectedAreaOnly(): void {
    this.store.dispatch(toggleSelectedAreaOnly());
  }

  toggleNorgespris(): void {
    this.showNorgespris.update((v) => !v);
  }

  toggleStromstotte(): void {
    this.showStromstotte.update((v) => !v);
  }

  toggleMenu(event: Event): void {
    event.stopPropagation();
    this.menuOpen.update((v) => !v);
  }

  @HostListener('document:click')
  closeMenu(): void {
    this.menuOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.menuOpen.set(false);
  }

  clearAllData(): void {
    localStorage.clear();
    location.reload();
  }
}
