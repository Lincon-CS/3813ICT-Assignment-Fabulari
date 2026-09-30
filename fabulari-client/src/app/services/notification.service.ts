import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';

/** Counts shown on the header bell and the inbox tabs (signals). */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly api = inject(ApiService);

  readonly unread = signal(0);
  readonly pendingIncoming = signal(0);
  /** Badge number: unread notifications. */
  readonly badge = computed(() => this.unread());

  /** Reload both counters from the server. */
  refresh(): void {
    this.api.notificationSummary().subscribe({
      next: (s) => {
        this.unread.set(s.unread);
        this.pendingIncoming.set(s.pendingIncoming);
      },
      error: () => undefined,
    });
  }

  /** Called when a live notification arrives. */
  bump(): void {
    this.unread.update((n) => n + 1);
    this.refresh();
  }

  /** Reset counters (on logout). */
  clear(): void {
    this.unread.set(0);
    this.pendingIncoming.set(0);
  }
}
