import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

/** Only signed-in users may enter; everyone else is sent to /login. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn() ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** Login/register pages are for signed-out users only. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn() ? router.createUrlTree([auth.homeRoute()]) : true;
};

/** Super Admin only (admin console). */
export const superAdminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isSuperAdmin() ? true : router.createUrlTree(['/discover']);
};

/** Members area (discover, chat, inbox): the Super Admin does not take part in chat. */
export const memberGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isSuperAdmin() ? router.createUrlTree(['/admin']) : true;
};

/** Group settings: only admins of that group may open the page. */
export const groupAdminGuard: CanActivateFn = (route) => {
  const api = inject(ApiService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const id = route.paramMap.get('groupId') ?? '';
  return api.getGroup(id).pipe(
    map((res) => {
      if (res.group.isAdmin) return true;
      toast.error('Only group admins can open community settings.');
      return router.createUrlTree(['/discover']);
    }),
    catchError(() => of(router.createUrlTree(['/discover']))),
  );
};
