import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, finalize, shareReplay, switchMap, tap, throwError } from 'rxjs';

let accessToken: string | null = null;
let sessionVersion = 0;
const legacyAccessTokenKey = 'rubrica.access-token';
if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(legacyAccessTokenKey);
export const getAccessToken = () => accessToken;
export const setAccessToken = (token: string | null): void => {
  sessionVersion += 1;
  accessToken = token;
  if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(legacyAccessTokenKey);
};
interface RefreshResponse { access_token: string; }
let refresh: { version: number; response$: Observable<RefreshResponse> } | null = null;

function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 401;
}

export const apiAuthInterceptor: HttpInterceptorFn = (request, next) => {
  const http = inject(HttpClient);
  const token = getAccessToken();
  const requestVersion = sessionVersion;
  const headers = token ? request.headers.set('Authorization', `Bearer ${token}`) : request.headers;
  const authenticatedRequest = request.clone({ headers, withCredentials: true });

  return next(authenticatedRequest).pipe(
    catchError((error: unknown) => {
      if (
        !isUnauthorized(error) || requestVersion !== sessionVersion ||
        request.url.includes('/auth/refresh') || request.url.includes('/auth/login') || request.url.includes('/auth/mfa/challenge')
      ) {
        return throwError(() => error);
      }
      if (refresh?.version !== requestVersion) {
        const response$ = http.post<RefreshResponse>('/auth/refresh', {}, { withCredentials: true }).pipe(
          tap(response => {
            if (requestVersion === sessionVersion) accessToken = response.access_token;
          }),
          catchError((refreshError: unknown) => {
            if (requestVersion === sessionVersion) setAccessToken(null);
            return throwError(() => refreshError);
          }),
          finalize(() => { if (refresh?.version === requestVersion) refresh = null; }),
          shareReplay({ bufferSize: 1, refCount: false }),
        );
        refresh = { version: requestVersion, response$ };
      }
      return refresh.response$.pipe(
        switchMap((response) => {
          if (requestVersion !== sessionVersion || getAccessToken() !== response.access_token) {
            return throwError(() => error);
          }
          return next(request.clone({
            headers: request.headers.set('Authorization', `Bearer ${response.access_token}`),
            withCredentials: true,
          })).pipe(
            catchError((retryError: unknown) => {
              if (isUnauthorized(retryError) && requestVersion === sessionVersion && getAccessToken() === response.access_token) {
                setAccessToken(null);
              }
              return throwError(() => retryError);
            }),
          );
        }),
      );
    }),
  );
};
