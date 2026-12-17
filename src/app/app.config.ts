import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideStore } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import { isDevMode } from '@angular/core';

import { routes } from './app.routes';
import { PricesEffects, pricesReducer } from './store';
import { isChunkLoadError, reloadForStaleAssets } from './utils/stale-assets';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      // A stale cached main.js can point at a lazy chunk a newer deploy removed.
      withNavigationErrorHandler(({ error }) => {
        if (isChunkLoadError(error)) reloadForStaleAssets();
      }),
    ),
    provideHttpClient(withXhr()),
    provideStore({ prices: pricesReducer }),
    provideEffects([PricesEffects]),
    provideStoreDevtools({ maxAge: 25, logOnly: !isDevMode() }),
  ],
};
