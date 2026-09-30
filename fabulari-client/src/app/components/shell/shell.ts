import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { Avatar } from '../ui/avatar';
import { Brand } from '../ui/brand';
import { Icon } from '../ui/icon';

/**
 * Layout for every signed-in page: header (brand, search, bell, user menu),
 * the live socket connection and real-time notification toasts.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, ReactiveFormsModule, Avatar, Brand, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly notifications = inject(NotificationService);
  private readonly socket = inject(SocketService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly menuOpen = signal(false);
  protected readonly search = new FormControl('', { nonNullable: true });

  constructor() {
    // Open the socket as soon as we have a token; refresh badge counts.
    effect(() => {
      const token = this.auth.token();
      if (token) {
        this.socket.connect(token);
        this.notifications.refresh();
      }
    });
    this.socket.notification$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((n) => {
      this.toast.info(n.title);
      this.notifications.bump();
      this.auth.refresh(); // a notification may have changed our role (e.g. became group admin)
    });
    this.socket.accessRevoked$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.toast.error('Your access to a community was removed.');
      void this.router.navigate(['/discover']);
    });
  }

  /** Enter in the search box: go to Discover filtered by the query. */
  protected runSearch(): void {
    void this.router.navigate(['/discover'], { queryParams: { q: this.search.value.trim() || null } });
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    this.socket.disconnect();
    this.notifications.clear();
    this.auth.logout();
  }
}
