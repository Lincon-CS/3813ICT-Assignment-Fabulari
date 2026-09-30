import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AdminRequest, Channel, Group, Member } from '../../models';
import { ApiService } from '../../services/api.service';
import { ToastService } from '../../services/toast.service';
import { ageLabel, errorMessage, fieldErrors, timeAgo } from '../../utils/format';
import { Avatar } from '../ui/avatar';
import { ConfirmService } from '../ui/confirm';
import { Icon } from '../ui/icon';

type Tab = 'members' | 'rooms' | 'requests' | 'bans';

/**
 * Community settings for group admins: edit the group, manage members
 * (ban, appoint / remove admins, leave), rooms, pending join requests and
 * escalate a user to the Super Admin for deletion.
 */
@Component({
  selector: 'app-group-settings',
  imports: [ReactiveFormsModule, RouterLink, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './group-settings.html',
})
export class GroupSettings {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  protected readonly ageLabel = ageLabel;
  protected readonly timeAgo = timeAgo;

  /** Route parameter (bound with withComponentInputBinding). */
  readonly groupId = input.required<string>();

  protected readonly group = signal<Group | null>(null);
  protected readonly channels = signal<Channel[]>([]);
  protected readonly members = signal<Member[]>([]);
  protected readonly memberTotal = signal(0);
  protected readonly memberPage = signal(1);
  protected readonly requests = signal<AdminRequest[]>([]);
  protected readonly bans = signal<{ email: string; reason: string; createdAt: string }[]>([]);
  protected readonly tab = signal<Tab>('members');
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly serverErrors = signal<Record<string, string>>({});
  protected readonly ageOptions = [0, 13, 16, 18, 21];
  protected readonly accents = ['sky', 'sun', 'coral', 'navy'];
  protected readonly memberLimit = 10;
  protected readonly pendingCount = computed(() => this.requests().length);

  protected readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(30)]],
    description: ['', [Validators.required, Validators.maxLength(250)]],
    ageLimit: [0],
    accent: ['sky'],
  });
  protected readonly roomName = this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(30), Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9 _-]*$/)]);
  protected readonly report = this.fb.nonNullable.group({
    targetEmail: ['', [Validators.required, Validators.email]],
    reason: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(250)]],
  });

  constructor() {
    effect(() => {
      const id = this.groupId();
      untracked(() => this.loadAll(id));
    });
  }

  private loadAll(id: string): void {
    this.loading.set(true);
    this.api.getGroup(id).subscribe({
      next: (res) => {
        this.group.set(res.group);
        this.channels.set(res.channels);
        this.form.reset({ title: res.group.title, description: res.group.description, ageLimit: res.group.ageLimit, accent: res.group.accent });
        this.loading.set(false);
        this.loadMembers();
        this.loadRequests();
        this.loadBans();
      },
      error: (err) => {
        this.loading.set(false);
        this.toast.error(errorMessage(err));
        void this.router.navigate(['/discover']);
      },
    });
  }

  protected loadMembers(): void {
    this.api.members(this.groupId(), this.memberPage(), this.memberLimit).subscribe({
      next: (r) => { this.members.set(r.items); this.memberTotal.set(r.total); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  protected memberPages(): number {
    return Math.max(1, Math.ceil(this.memberTotal() / this.memberLimit));
  }

  protected goMemberPage(delta: number): void {
    this.memberPage.update((p) => Math.min(this.memberPages(), Math.max(1, p + delta)));
    this.loadMembers();
  }

  private loadRequests(): void {
    this.api.listRequests({ box: 'incoming', status: 'pending', groupId: this.groupId(), limit: 50 }).subscribe({ next: (r) => this.requests.set(r.items), error: () => undefined });
  }

  private loadBans(): void {
    this.api.bans(this.groupId()).subscribe({ next: (r) => this.bans.set(r.items), error: () => undefined });
  }

  protected save(): void {
    this.serverErrors.set({});
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.api.updateGroup(this.groupId(), { ...v, ageLimit: Number(v.ageLimit) }).subscribe({
      next: (r) => {
        this.group.set(r.group);
        this.form.markAsPristine();
        this.saving.set(false);
        this.toast.success('Community settings saved.');
      },
      error: (err) => {
        this.saving.set(false);
        this.serverErrors.set(fieldErrors(err));
        this.toast.error(errorMessage(err));
      },
    });
  }

  // ---------- members ----------
  protected async ban(m: Member): Promise<void> {
    const res = await this.confirm.ask({ title: `Ban ${m.firstName} ${m.lastName}?`, message: 'They are removed immediately and cannot ask to rejoin unless you lift the ban.', confirmText: 'Ban from group', danger: true, inputLabel: 'Reason', inputRequired: true });
    if (!res.ok || !m.email) return;
    this.api.ban(this.groupId(), m.email, res.text.trim()).subscribe({
      next: () => { this.toast.success(`${m.firstName} was banned.`); this.loadMembers(); this.loadBans(); this.refreshGroup(); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  protected makeAdmin(m: Member): void {
    if (!m.email) return;
    this.api.appointAdmin(this.groupId(), m.email).subscribe({
      next: () => { this.toast.success(`${m.firstName} is now an admin.`); this.loadMembers(); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  protected dropAdmin(m: Member): void {
    if (!m.email) return;
    this.api.removeAdmin(this.groupId(), m.email).subscribe({
      next: () => { this.toast.success(`${m.firstName} is no longer an admin.`); this.loadMembers(); },
      error: (err) => this.toast.error(errorMessage(err)), // e.g. last admin
    });
  }

  protected unban(email: string): void {
    this.api.unban(this.groupId(), email).subscribe({
      next: () => { this.toast.success('Ban lifted.'); this.loadBans(); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  protected async leave(): Promise<void> {
    const g = this.group();
    if (!g) return;
    const { ok } = await this.confirm.ask({ title: `Leave ${g.title}?`, message: 'If you are the only admin you must appoint another admin first.', confirmText: 'Leave community', danger: true });
    if (!ok) return;
    this.api.leaveGroup(g.id).subscribe({
      next: () => { this.toast.success(`You left ${g.title}.`); this.api.me().subscribe((r) => void r); void this.router.navigate(['/discover']); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  // ---------- rooms ----------
  protected addRoom(): void {
    if (this.roomName.invalid) {
      this.roomName.markAsTouched();
      return;
    }
    this.api.createChannel(this.groupId(), this.roomName.value.trim()).subscribe({
      next: (r) => { this.channels.update((l) => [...l, r.channel]); this.roomName.reset(''); this.toast.success(`#${r.channel.name} created.`); },
      error: (err) => this.toast.error(fieldErrors(err)['name'] ?? errorMessage(err)),
    });
  }

  protected async removeRoom(c: Channel): Promise<void> {
    const { ok } = await this.confirm.ask({ title: `Remove #${c.name}?`, message: 'Its recent messages are deleted and members are moved out of the room.', confirmText: 'Remove room', danger: true });
    if (!ok) return;
    this.api.deleteChannel(this.groupId(), c.id).subscribe({
      next: () => { this.channels.update((l) => l.filter((x) => x.id !== c.id)); this.toast.success('Room removed.'); },
      error: (err) => this.toast.error(errorMessage(err)),
    });
  }

  // ---------- requests ----------
  protected decide(r: AdminRequest, decision: 'approved' | 'denied'): void {
    this.api.resolveRequest(r.id, decision).subscribe({
      next: () => {
        this.requests.update((l) => l.filter((x) => x.id !== r.id));
        this.toast.success(decision === 'approved' ? this.approvedText(r) : 'Request denied.');
        if (decision === 'approved') { this.loadMembers(); this.refreshGroup(); this.loadBans(); this.reloadChannels(); }
      },
      error: (err) => { this.toast.error(errorMessage(err)); this.loadRequests(); },
    });
  }

  /** Short label for a request type. */
  protected requestLabel(r: AdminRequest): string {
    return r.type === 'room_create' ? 'New room' : r.type === 'user_ban' ? 'Ban request' : 'Join request';
  }

  /** One line describing what the request asks for. */
  protected requestDetail(r: AdminRequest): string {
    if (r.type === 'room_create') return `Wants a room called #${r.roomName}${r.roomDescription ? ` - ${r.roomDescription}` : ''}`;
    if (r.type === 'user_ban') return `Wants ${r.targetName} banned. Reason: ${r.reason}`;
    return r.message || 'No message';
  }

  private approvedText(r: AdminRequest): string {
    if (r.type === 'room_create') return `#${r.roomName} was created.`;
    if (r.type === 'user_ban') return `${r.targetName} was banned.`;
    return `${r.senderName} joined.`;
  }

  private reloadChannels(): void {
    this.api.getGroup(this.groupId()).subscribe({ next: (r) => this.channels.set(r.channels), error: () => undefined });
  }

  // ---------- escalate ----------
  protected escalate(): void {
    if (this.report.invalid) {
      this.report.markAllAsTouched();
      return;
    }
    this.api.reportUser({ groupId: this.groupId(), ...this.report.getRawValue() }).subscribe({
      next: () => { this.toast.success('Report sent to the Super Admins.'); this.report.reset({ targetEmail: '', reason: '' }); },
      error: (err) => this.toast.error(fieldErrors(err)['targetEmail'] ?? errorMessage(err)),
    });
  }

  private refreshGroup(): void {
    this.api.getGroup(this.groupId()).subscribe({ next: (r) => this.group.set(r.group), error: () => undefined });
  }
}
