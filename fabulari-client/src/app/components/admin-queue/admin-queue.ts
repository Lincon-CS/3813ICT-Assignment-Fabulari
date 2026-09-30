import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { AdminRequest, LogCategory, LogEntry, User } from '../../models';
import { ApiService } from '../../services/api.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { ageLabel, clockTime, errorMessage, timeAgo } from '../../utils/format';
import { Avatar } from '../ui/avatar';
import { ConfirmService } from '../ui/confirm';

type LogFilter = LogCategory | 'all';

/**
 * Super Admin console: review group applications and user deletion reports,
 * watch the activity log, and search / delete users. Updates live via sockets.
 */
@Component({
  selector: 'app-admin-queue',
  imports: [ReactiveFormsModule, Avatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-queue.html',
})
export class AdminQueue {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly socket = inject(SocketService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly ageLabel = ageLabel;
  protected readonly timeAgo = timeAgo;
  protected readonly clockTime = clockTime;

  protected readonly applications = signal<AdminRequest[]>([]);
  protected readonly reports = signal<AdminRequest[]>([]);
  protected readonly working = signal<string | null>(null);
  protected readonly queueError = signal('');

  protected readonly filter = signal<LogFilter>('all');
  protected readonly logPage = signal(1);
  protected readonly logs = signal<LogEntry[]>([]);
  protected readonly logTotal = signal(0);
  protected readonly logsLoading = signal(true);
  protected readonly logLimit = 10;
  protected readonly filters: { id: LogFilter; label: string }[] = [
    { id: 'all', label: 'All Logs' },
    { id: 'safety', label: 'Bans & Safety' },
    { id: 'user', label: 'New Users' },
    { id: 'group', label: 'Group Actions' },
  ];

  protected readonly userSearch = new FormControl('', { nonNullable: true });
  protected readonly userPage = signal(1);
  protected readonly users = signal<User[]>([]);
  protected readonly userTotal = signal(0);
  protected readonly userLimit = 8;

  constructor() {
    effect(() => {
      const f = this.filter();
      const p = this.logPage();
      untracked(() => this.loadLogs(f, p));
    });
    this.loadQueue();
    this.loadUsers();
    this.userSearch.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.userPage.set(1);
      this.loadUsers();
    });
    // New applications / reports arrive live.
    this.socket.notification$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadQueue();
      this.loadLogs(this.filter(), this.logPage(), true);
    });
  }

  private loadQueue(): void {
    this.api.listRequests({ box: 'incoming', status: 'pending', limit: 50 }).subscribe({
      next: (r) => {
        this.applications.set(r.items.filter((x) => x.type === 'group_create'));
        this.reports.set(r.items.filter((x) => x.type === 'user_delete'));
        this.queueError.set('');
      },
      error: (err) => this.queueError.set(errorMessage(err)),
    });
  }

  private loadLogs(f: LogFilter, p: number, quiet = false): void {
    if (!quiet) this.logsLoading.set(true);
    this.api.logs(f, p, this.logLimit).subscribe({
      next: (r) => { this.logs.set(r.items); this.logTotal.set(r.total); this.logsLoading.set(false); },
      error: (err) => { this.logsLoading.set(false); this.toast.error(errorMessage(err)); },
    });
  }

  protected setFilter(f: LogFilter): void {
    this.filter.set(f);
    this.logPage.set(1);
  }

  protected logPages(): number {
    return Math.max(1, Math.ceil(this.logTotal() / this.logLimit));
  }

  protected tagClass(c: LogCategory): string {
    return c === 'safety' ? 'coral' : c === 'user' ? 'sky' : c === 'group' ? 'sun' : 'grey';
  }

  protected tagLabel(c: LogCategory): string {
    return c === 'safety' ? 'SAFETY BAN' : c === 'user' ? 'USER ACTION' : c === 'group' ? 'GROUP ACTION' : 'SYSTEM CORE';
  }

  protected async decide(r: AdminRequest, decision: 'approved' | 'denied'): Promise<void> {
    let note = '';
    if (decision === 'denied' || r.type === 'user_delete') {
      const res = await this.confirm.ask({
        title: decision === 'approved' ? `Delete ${r.targetName}?` : 'Deny this request?',
        message: decision === 'approved' ? 'This permanently removes the user and their messages. It cannot be undone.' : `${r.senderName} will be told it was denied.`,
        confirmText: decision === 'approved' ? 'Delete user' : 'Deny',
        danger: true,
        inputLabel: decision === 'denied' ? 'Reason (optional)' : undefined,
      });
      if (!res.ok) return;
      note = res.text.trim();
    }
    this.working.set(r.id);
    this.api.resolveRequest(r.id, decision, note).subscribe({
      next: () => {
        this.working.set(null);
        this.toast.success(decision === 'approved' ? 'Approved.' : 'Denied.');
        this.loadQueue();
        this.loadLogs(this.filter(), this.logPage(), true);
        this.loadUsers();
      },
      error: (err) => { this.working.set(null); this.toast.error(errorMessage(err)); this.loadQueue(); },
    });
  }

  // ---------- users ----------
  protected loadUsers(): void {
    this.api.listUsers(this.userSearch.value, this.userPage(), this.userLimit).subscribe({
      next: (r) => { this.users.set(r.items); this.userTotal.set(r.total); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  protected userPages(): number {
    return Math.max(1, Math.ceil(this.userTotal() / this.userLimit));
  }

  protected goUserPage(delta: number): void {
    this.userPage.update((p) => Math.min(this.userPages(), Math.max(1, p + delta)));
    this.loadUsers();
  }

  protected async deleteUser(u: User): Promise<void> {
    const { ok } = await this.confirm.ask({ title: `Delete ${u.firstName} ${u.lastName}?`, message: 'This permanently removes the account and its messages. Groups they solely administer are handed to another member.', confirmText: 'Delete user', danger: true });
    if (!ok) return;
    this.api.deleteUser(u.email).subscribe({
      next: (r) => { this.toast.success(r.message); this.loadUsers(); this.loadLogs(this.filter(), this.logPage(), true); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }
}
