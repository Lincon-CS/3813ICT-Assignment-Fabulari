import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppNotification, NotificationKind } from '../../models';
import { ApiService } from '../../services/api.service';
import { NotificationService } from '../../services/notification.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { errorMessage, timeAgo } from '../../utils/format';
import { ConfirmService } from '../ui/confirm';
import { Icon } from '../ui/icon';

type Tab = 'all' | NotificationKind;

/**
 * Inbox: the internal request queue, kept apart from chat. Group admins
 * approve/deny join requests here; everyone sees the outcome of their own
 * requests and system alerts. New items arrive live over the socket.
 */
@Component({
  selector: 'app-inbox',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inbox.html',
})
export class Inbox {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly socket = inject(SocketService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly counts = inject(NotificationService);
  protected readonly timeAgo = timeAgo;

  protected readonly tab = signal<Tab>('all');
  protected readonly page = signal(1);
  protected readonly items = signal<AppNotification[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly working = signal<string | null>(null);
  protected readonly tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'all', label: 'All Notifications', icon: 'bell' },
    { id: 'incoming', label: 'Incoming Requests', icon: 'user-plus' },
    { id: 'outgoing', label: 'Outgoing Status', icon: 'arrow' },
    { id: 'system', label: 'System Alerts', icon: 'chip' },
  ];
  private readonly pageSize = 10;

  constructor() {
    effect(() => {
      const t = this.tab();
      const p = this.page();
      untracked(() => this.load(t, p));
    });
    this.socket.notification$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(this.tab(), this.page(), true));
  }

  protected setTab(t: Tab): void {
    this.tab.set(t);
    this.page.set(1);
  }

  protected pages(): number {
    return Math.max(1, Math.ceil(this.total() / this.pageSize));
  }

  private load(tab: Tab, page: number, quiet = false): void {
    if (!quiet) this.loading.set(true);
    this.error.set('');
    this.api.notifications(tab, page, this.pageSize).subscribe({
      next: (res) => {
        this.items.set(res.items);
        this.total.set(res.total);
        this.counts.unread.set(res.unread);
        this.counts.pendingIncoming.set(res.pendingIncoming);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }

  protected markAllRead(): void {
    this.api.markAllRead().subscribe({
      next: () => {
        this.items.update((l) => l.map((n) => ({ ...n, read: true })));
        this.counts.unread.set(0);
      },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  /** Approve or deny a request straight from its notification. */
  protected async decide(n: AppNotification, decision: 'approved' | 'denied'): Promise<void> {
    const r = n.request;
    if (!r) return;
    let note = '';
    if (decision === 'denied') {
      const res = await this.confirm.ask({ title: 'Deny this request?', message: `${r.senderName} will be told it was denied.`, confirmText: 'Deny', danger: true, inputLabel: 'Reason (optional)' });
      if (!res.ok) return;
      note = res.text.trim();
    }
    this.working.set(r.id);
    this.api.resolveRequest(r.id, decision, note).subscribe({
      next: (res) => {
        this.working.set(null);
        this.items.update((l) => l.map((x) => (x.request?.id === r.id ? { ...x, read: true, request: res.request } : x)));
        this.counts.refresh();
        this.toast.success(decision === 'approved' ? 'Request approved.' : 'Request denied.');
      },
      error: (err) => {
        this.working.set(null);
        this.toast.error(errorMessage(err));
        this.load(this.tab(), this.page(), true); // someone else may have handled it
      },
    });
  }
}
