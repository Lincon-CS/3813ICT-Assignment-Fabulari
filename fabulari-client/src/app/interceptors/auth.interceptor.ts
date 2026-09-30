import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { API_URL } from '../config';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

/**
 * Adds the Bearer token to every API request. If the server answers 401 for a
 * signed-in user (expired token, deleted account) the session is cleared and
 * the user is sent back to the login page.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const toast = inject(ToastService);
  const token = auth.token();
  const isApi = req.url.startsWith(API_URL);
  const authed = token && isApi ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(authed).pipe(
    catchError((err: HttpErrorResponse) => {
      const isLoginCall = req.url.endsWith('/auth/login');
      if (err.status === 401 && isApi && token && !isLoginCall) {
        auth.logout();
        toast.info('Your session ended. Please sign in again.');
      }
      return throwError(() => err);
    }),
  );
};
