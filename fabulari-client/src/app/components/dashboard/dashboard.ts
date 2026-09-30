import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Group } from '../../models';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { ageLabel, errorMessage, fieldErrors } from '../../utils/format';
import { Icon } from '../ui/icon';
import { Modal } from '../ui/modal';

type Scope = 'all' | 'mine' | 'recommended';

/**
 * "Discover Communities": browse every group (search, tabs, pagination), see
 * which ones you can join, request access, and apply to create a new one.
 */
@Component({
  selector: 'app-dashboard',
  imports: [ReactiveFormsModule, RouterLink, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
})
export class Dashboard {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly socket = inject(SocketService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);
  protected readonly ageLabel = ageLabel;

  protected readonly scope = signal<Scope>('all');
  protected readonly page = signal(1);
  protected readonly groups = signal<Group[]>([]);
  protected readonly total = signal(0);
  protected readonly limit = 9;
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  /** Group ids with a request currently being sent. */
  protected readonly busy = signal<Set<string>>(new Set());

  /** The search text lives in the URL (?q=) so the header search box and reloads work. */
  protected readonly query = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('q') ?? '')), { initialValue: '' });

  // ---- "apply to create a community" modal ----
  protected readonly applyOpen = signal(false);
  protected readonly applying = signal(false);
  protected readonly applyError = signal('');
  protected readonly applyServer = signal<Record<string, string>>({});
  protected readonly applyForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(30)]],
    description: ['', [Validators.required, Validators.maxLength(250)]],
    ageLimit: [0],
    accent: ['sky'],
  });
  protected readonly ageOptions = [0, 13, 16, 18, 21];
  protected readonly accents = ['sky', 'sun', 'coral', 'navy'];

  constructor() {
    // Reload whenever scope, page or query changes.
    effect(() => {
      const scope = this.scope();
      const page = this.page();
      const q = this.query();
      untracked(() => this.load(scope, page, q));
    });
    // Live: a community was deleted or edited -> refresh the list.
    this.socket.groupDeleted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());
    this.socket.notification$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());
  }

  protected setScope(scope: Scope): void {
    this.scope.set(scope);
    this.page.set(1);
  }

  protected clearSearch(): void {
    void this.router.navigate([], { queryParams: { q: null } });
    this.page.set(1);
  }

  protected pages(): number {
    return Math.max(1, Math.ceil(this.total() / this.limit));
  }

  protected goPage(delta: number): void {
    this.page.update((p) => Math.min(this.pages(), Math.max(1, p + delta)));
  }

  private reload(): void {
    this.load(this.scope(), this.page(), this.query(), true);
  }

  private load(scope: Scope, page: number, q: string, quiet = false): void {
    if (!quiet) this.loading.set(true);
    this.loadError.set('');
    this.api.listGroups({ scope, page, q, limit: this.limit }).subscribe({
      next: (res) => {
        this.groups.set(res.items);
        this.total.set(res.total);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadError.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }

  /** Ask to join a group (its admins review the request in their inbox). */
  protected requestJoin(group: Group): void {
    this.busy.update((s) => new Set(s).add(group.id));
    this.api.requestToJoin(group.id).subscribe({
      next: () => {
        this.toast.success(`Request sent to the admins of ${group.title}.`);
        this.groups.update((list) => list.map((g) => (g.id === group.id ? { ...g, hasPendingRequest: true } : g)));
        this.busy.update((s) => { const n = new Set(s); n.delete(group.id); return n; });
      },
      error: (err) => {
        this.toast.error(errorMessage(err));
        this.busy.update((s) => { const n = new Set(s); n.delete(group.id); return n; });
      },
    });
  }

  protected submitApplication(): void {
    this.applyError.set('');
    this.applyServer.set({});
    if (this.applyForm.invalid) {
      this.applyForm.markAllAsTouched();
      this.applyError.set('Add a title (30 characters max) and a description (250 characters max).');
      return;
    }
    this.applying.set(true);
    const v = this.applyForm.getRawValue();
    this.api.applyForGroup({ ...v, ageLimit: Number(v.ageLimit) }).subscribe({
      next: () => {
        this.applying.set(false);
        this.applyOpen.set(false);
        this.applyForm.reset({ title: '', description: '', ageLimit: 0, accent: 'sky' });
        this.toast.success('Application sent. The Super Admin will review it and you will hear back in your inbox.');
      },
      error: (err) => {
        this.applying.set(false);
        this.applyError.set(errorMessage(err));
        this.applyServer.set(fieldErrors(err));
      },
    });
  }
}
