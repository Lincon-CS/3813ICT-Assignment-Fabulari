import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { authGuard, guestGuard, memberGuard, superAdminGuard } from './auth.guards';

/** Minimal AuthService double driven by two signals. */
function fakeAuth(loggedIn: boolean, superAdmin: boolean) {
  return {
    isLoggedIn: signal(loggedIn),
    isSuperAdmin: signal(superAdmin),
    homeRoute: () => (superAdmin ? '/admin' : '/discover'),
  };
}

function run(guard: typeof authGuard, url = '/discover') {
  return TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot));
}

describe('route guards', () => {
  const setup = (loggedIn: boolean, superAdmin = false) =>
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: fakeAuth(loggedIn, superAdmin) }] });

  it('authGuard sends signed-out users to /login and remembers where they were going', () => {
    setup(false);
    const result = run(authGuard, '/inbox') as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/login?returnUrl=%2Finbox');
  });

  it('authGuard lets signed-in users through', () => {
    setup(true);
    expect(run(authGuard)).toBe(true);
  });

  it('guestGuard keeps signed-in users off the login page', () => {
    setup(true);
    expect(run(guestGuard)).toBeInstanceOf(UrlTree);
    TestBed.resetTestingModule();
    setup(false);
    expect(run(guestGuard)).toBe(true);
  });

  it('superAdminGuard blocks ordinary users', () => {
    setup(true, false);
    expect(TestBed.inject(Router).serializeUrl(run(superAdminGuard) as UrlTree)).toBe('/discover');
  });

  it('memberGuard sends the Super Admin to the admin console', () => {
    setup(true, true);
    expect(TestBed.inject(Router).serializeUrl(run(memberGuard) as UrlTree)).toBe('/admin');
  });
});
