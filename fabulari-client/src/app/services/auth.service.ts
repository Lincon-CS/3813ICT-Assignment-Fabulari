import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { ApiService } from './api.service';
import { Theme, User } from '../models';

const STORAGE_KEY = 'fabulari.session';

interface StoredSession {
  token: string;
  user: User;
}

/**
 * Holds the signed-in user and token as signals. "Remember me" stores the
 * session in localStorage; otherwise it lives in sessionStorage (cleared when
 * the tab closes). Also applies the user's theme to the document.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(null);
  readonly user = signal<User | null>(null);

  readonly isLoggedIn = computed(() => Boolean(this.token() && this.user()));
  readonly isSuperAdmin = computed(() => this.user()?.role === 'super_admin');
  readonly isGroupAdmin = computed(() => this.user()?.role === 'group_admin');
  readonly displayName = computed(() => {
    const u = this.user();
    return u ? `${u.firstName} ${u.lastName}` : '';
  });
  /** Label shown under the name in the header. */
  readonly roleLabel = computed(() => {
    switch (this.user()?.role) {
      case 'super_admin': return 'Super Admin';
      case 'group_admin': return 'Group Admin';
      default: return 'Member';
    }
  });

  constructor() {
    this.restore();
    // Keep <html data-theme / data-font> in sync with the user's preferences.
    effect(() => {
      const theme = this.user()?.theme ?? { mode: 'light', fontSize: 'md' };
      this.applyTheme(theme);
    });
  }

  /** Sign in; stores the session on success. */
  login(email: string, password: string, remember: boolean): Observable<{ token: string; user: User }> {
    return this.api.login(email, password).pipe(tap((res) => this.startSession(res.token, res.user, remember)));
  }

  /** Create an account and sign in immediately. */
  register(body: Record<string, unknown>): Observable<{ token: string; user: User }> {
    return this.api.register(body).pipe(tap((res) => this.startSession(res.token, res.user, false)));
  }

  /** Replace the stored user (after profile edits, role changes...). */
  setUser(user: User): void {
    this.user.set(user);
    const token = this.token();
    if (token) this.persist({ token, user }, Boolean(localStorage.getItem(STORAGE_KEY)));
  }

  /** Re-read the user from the server (e.g. role may have changed). */
  refresh(): void {
    if (!this.token()) return;
    this.api.me().subscribe({ next: (res) => this.setUser(res.user), error: () => undefined });
  }

  /** Clear the session and go to the login page. */
  logout(redirect = true): void {
    this.token.set(null);
    this.user.set(null);
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    if (redirect) void this.router.navigate(['/login']);
  }

  /** Route the user lands on after signing in. */
  homeRoute(): string {
    return this.isSuperAdmin() ? '/admin' : '/discover';
  }

  private startSession(token: string, user: User, remember: boolean): void {
    this.token.set(token);
    this.user.set(user);
    this.persist({ token, user }, remember);
  }

  private persist(session: StoredSession, remember: boolean): void {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    (remember ? localStorage : sessionStorage).setItem(STORAGE_KEY, JSON.stringify(session));
  }

  /** Load a saved session (if any) and verify it with the server in the background. */
  private restore(): void {
    const raw = localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as StoredSession;
      if (saved.token && saved.user) {
        this.token.set(saved.token);
        this.user.set(saved.user);
        this.refresh();
      }
    } catch {
      this.logout(false);
    }
  }

  private applyTheme(theme: Theme): void {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme.mode);
    root.setAttribute('data-font', theme.fontSize);
  }
}
