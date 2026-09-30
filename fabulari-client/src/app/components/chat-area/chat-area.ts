import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { Channel, ChatMessage, Group, Member } from '../../models';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { ChatSessionService } from '../../services/chat-session.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { clockTime, errorMessage, fieldErrors } from '../../utils/format';
import { mergeSession } from '../../utils/session';
import { imageFileError, readFileAsDataUrl } from '../../utils/validators';
import { Avatar } from '../ui/avatar';
import { ConfirmService } from '../ui/confirm';
import { Icon } from '../ui/icon';
import { Modal } from '../ui/modal';

const EMOJIS = ['😀', '😂', '😍', '🎉', '👍', '🙏', '🔥', '👀', '💡', '🎨', '☕', '❤️'];

/**
 * The live chat screen: community + room sidebar, message list, join/leave
 * pop-ups, image attachments, own-message deletion, and member requests
 * (ask for a new room / ask for a ban). All live behaviour goes through
 * Socket.IO (SocketService). There are deliberately no typing indicators,
 * read receipts, replies or clickable links (see the specification).
 */
@Component({
  selector: 'app-chat-area',
  imports: [RouterLink, Avatar, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-area.html',
})
export class ChatArea {
  private readonly api = inject(ApiService);
  private readonly socket = inject(SocketService);
  private readonly session = inject(ChatSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);
  protected readonly clockTime = clockTime;
  protected readonly emojis = EMOJIS;

  private readonly params = toSignal(this.route.paramMap.pipe(map((p) => ({ groupId: p.get('groupId'), channelId: p.get('channelId') }))), {
    initialValue: { groupId: null as string | null, channelId: null as string | null },
  });

  protected readonly myGroups = signal<Group[]>([]);
  protected readonly groupsLoaded = signal(false);
  protected readonly group = signal<Group | null>(null);
  protected readonly channels = signal<Channel[]>([]);
  protected readonly channel = signal<Channel | null>(null);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly newIds = signal<Set<string>>(new Set());
  protected readonly online = signal<string[]>([]);
  protected readonly presenceNote = signal('');
  protected readonly popup = signal('');
  protected readonly loadingRoom = signal(false);
  protected readonly roomError = signal('');
  protected readonly sidebarOpen = signal(false);
  protected readonly emojiOpen = signal(false);
  protected readonly text = signal('');
  protected readonly attachment = signal<string | null>(null);
  protected readonly attachError = signal('');
  protected readonly sending = signal(false);
  protected readonly lightbox = signal<string | null>(null);
  protected readonly connected = this.socket.connected;

  // members panel + "report a member"
  protected readonly membersOpen = signal(false);
  protected readonly members = signal<Member[]>([]);

  // "request a room" dialog
  protected readonly roomOpen = signal(false);
  protected readonly roomName = signal('');
  protected readonly roomDesc = signal('');
  protected readonly roomBusy = signal(false);
  protected readonly roomError2 = signal('');

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private popupTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.loadMyGroups();

    // Route changed -> open that community / room.
    effect(() => {
      const { groupId, channelId } = this.params();
      untracked(() => void this.openRoute(groupId, channelId));
    });

    // Keep the view scrolled to the newest message.
    effect(() => {
      this.messages();
      const el = this.scroller()?.nativeElement;
      if (el) setTimeout(() => (el.scrollTop = el.scrollHeight));
    });

    const s = this.socket;
    s.message$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => {
      if (m.channelId !== this.channel()?.id) return;
      this.messages.update((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
      this.newIds.update((set) => new Set(set).add(m.id));
      this.remember();
    });
    s.deleted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((d) => {
      if (d.channelId !== this.channel()?.id) return;
      this.messages.update((list) => list.filter((m) => m.id !== d.messageId));
      this.remember();
    });
    // Pop-up notification for everyone in the room when someone joins or leaves it.
    s.joined$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e) => {
      if (e.channelId !== this.channel()?.id) return;
      this.online.update((l) => (l.includes(e.user.name) ? l : [...l, e.user.name]));
      this.announce(`${e.user.name} joined the ${this.channel()?.name} room`, `${e.user.name} joined the room`);
    });
    s.left$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e) => {
      if (e.channelId !== this.channel()?.id) return;
      this.online.update((l) => l.filter((n) => n !== e.user.name));
      this.announce(`${e.user.name} left the ${this.channel()?.name} room`, `${e.user.name} left the room`);
    });
    s.channelCreated$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((d) => {
      if (d.channel.groupId === this.group()?.id) this.channels.update((l) => (l.some((c) => c.id === d.channel.id) ? l : [...l, d.channel]));
    });
    s.channelDeleted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((d) => {
      if (d.groupId !== this.group()?.id) return;
      this.channels.update((l) => l.filter((c) => c.id !== d.channelId));
      if (this.channel()?.id === d.channelId) {
        this.toast.info('That room was removed by an admin.');
        const next = this.channels()[0];
        void this.router.navigate(next ? ['/chat', d.groupId, next.id] : ['/chat', d.groupId]);
      }
    });
    s.groupUpdated$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadMyGroups();
      const g = this.group();
      if (g) this.api.getGroup(g.id).subscribe({ next: (r) => this.group.set(r.group), error: () => undefined });
    });
    s.groupDeleted$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((d) => {
      this.loadMyGroups();
      if (d.groupId === this.group()?.id) {
        this.toast.info('This community was removed.');
        void this.router.navigate(['/chat']);
      }
    });
    s.accessRevoked$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.loadMyGroups());
    // After a network drop the service re-joins the room; merge the fresh history with our local copy.
    s.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((res) => {
      const c = this.channel();
      if (res.ok && c) {
        this.messages.set(mergeSession(this.session.get(c.id), res.messages ?? []));
        this.online.set(res.online ?? []);
        this.remember();
      }
    });

    this.destroyRef.onDestroy(() => {
      this.socket.leaveChannel();
      clearTimeout(this.popupTimer);
    });
  }

  /** Save the visible messages as this session's local view of the room. */
  private remember(): void {
    const c = this.channel();
    if (c) this.session.save(c.id, this.messages());
  }

  private loadMyGroups(): void {
    this.api.listGroups({ scope: 'mine', limit: 30 }).subscribe({
      next: (res) => {
        this.myGroups.set(res.items);
        this.groupsLoaded.set(true);
        // /chat with no group: jump to the first community
        if (!this.params().groupId && res.items.length) void this.router.navigate(['/chat', res.items[0].id], { replaceUrl: true });
      },
      error: () => this.groupsLoaded.set(true),
    });
  }

  /** Load the group + its rooms, then join the requested room (or the first one). */
  private async openRoute(groupId: string | null, channelId: string | null): Promise<void> {
    if (!groupId) return;
    this.roomError.set('');
    if (this.group()?.id !== groupId) {
      this.channel.set(null);
      this.messages.set([]);
      try {
        const res = await new Promise<{ group: Group; channels: Channel[] }>((ok, no) => this.api.getGroup(groupId).subscribe({ next: ok, error: no }));
        this.group.set(res.group);
        this.channels.set(res.channels);
        void this.socket.watchGroup(groupId);
      } catch (err) {
        this.group.set(null);
        this.channels.set([]);
        this.roomError.set(errorMessage(err));
        return;
      }
    }
    const target = this.channels().find((c) => c.id === channelId) ?? this.channels()[0];
    if (!target) return;
    if (target.id !== channelId) {
      void this.router.navigate(['/chat', groupId, target.id], { replaceUrl: true });
      return;
    }
    await this.enterChannel(target);
  }

  private async enterChannel(channel: Channel): Promise<void> {
    if (this.channel()?.id === channel.id) return;
    this.channel.set(channel);
    this.messages.set([]);
    this.loadingRoom.set(true);
    this.presenceNote.set('');
    this.sidebarOpen.set(false);
    const res = await this.socket.joinChannel(channel.id);
    if (this.channel()?.id !== channel.id) return; // user already moved on
    this.loadingRoom.set(false);
    if (!res.ok) {
      this.roomError.set(res.error ?? 'Could not open this room.');
      return;
    }
    // Server gives the last 5; our session copy adds anything older we already saw.
    this.messages.set(mergeSession(this.session.get(channel.id), res.messages ?? []));
    this.remember();
    this.online.set(res.online ?? []);
    this.presenceNote.set(`${this.auth.displayName()} joined the ${channel.name} room`);
    setTimeout(() => this.box()?.nativeElement.focus());
  }

  /** Show a presence notice in the banner and as a short pop-up. */
  private announce(note: string, popup: string): void {
    this.presenceNote.set(note);
    this.popup.set(popup);
    clearTimeout(this.popupTimer);
    this.popupTimer = setTimeout(() => this.popup.set(''), 3500);
  }

  // ---------- composing ----------
  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.send();
    }
  }

  protected async pickImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const problem = imageFileError(file);
    this.attachError.set(problem ?? '');
    if (problem) return;
    this.attachment.set(await readFileAsDataUrl(file));
  }

  protected addEmoji(e: string): void {
    this.text.update((t) => t + e);
    this.emojiOpen.set(false);
    this.box()?.nativeElement.focus();
  }

  protected async send(): Promise<void> {
    const channel = this.channel();
    const text = this.text().trim();
    const image = this.attachment();
    if (!channel || this.sending() || (!text && !image)) return;
    this.sending.set(true);
    const res = await this.socket.sendMessage(channel.id, text, image);
    this.sending.set(false);
    if (!res.ok) {
      this.toast.error(res.error ?? 'Your message could not be sent.');
      return; // keep the draft so nothing is lost
    }
    this.text.set('');
    this.attachment.set(null);
    this.attachError.set('');
  }

  protected async deleteMessage(m: ChatMessage): Promise<void> {
    const channel = this.channel();
    if (!channel) return;
    const { ok } = await this.confirm.ask({ title: 'Delete this message?', message: 'It will disappear for everyone in this room.', confirmText: 'Delete', danger: true });
    if (!ok) return;
    const res = await this.socket.deleteMessage(channel.id, m.id);
    if (!res.ok) this.toast.error(res.error ?? 'Could not delete the message.');
  }

  // ---------- members panel + report ----------
  protected openMembers(): void {
    const g = this.group();
    if (!g) return;
    this.membersOpen.set(true);
    this.api.members(g.id, 1, 50).subscribe({ next: (r) => this.members.set(r.items), error: (e) => this.toast.error(errorMessage(e)) });
  }

  /** Ask the group admins to ban a member (a reason is required). */
  protected async reportMember(m: Member): Promise<void> {
    const g = this.group();
    if (!g) return;
    const res = await this.confirm.ask({
      title: `Ask admins to ban ${m.firstName} ${m.lastName}?`,
      message: 'The admins of this community will review your request. Tell them what happened.',
      confirmText: 'Send request',
      danger: true,
      inputLabel: 'Reason',
      inputRequired: true,
    });
    if (!res.ok) return;
    this.api.requestBan(g.id, m.id, res.text.trim()).subscribe({
      next: () => this.toast.success('Request sent to the community admins.'),
      error: (err) => this.toast.error(fieldErrors(err)['reason'] ?? errorMessage(err)),
    });
  }

  // ---------- request a new room ----------
  protected openRoomRequest(): void {
    this.roomName.set('');
    this.roomDesc.set('');
    this.roomError2.set('');
    this.roomOpen.set(true);
  }

  protected sendRoomRequest(): void {
    const g = this.group();
    const name = this.roomName().trim();
    if (!g) return;
    if (!name) {
      this.roomError2.set('Give the room a name.');
      return;
    }
    this.roomBusy.set(true);
    this.api.requestRoom(g.id, name, this.roomDesc().trim()).subscribe({
      next: () => {
        this.roomBusy.set(false);
        this.roomOpen.set(false);
        this.toast.success('Room request sent to the community admins.');
      },
      error: (err) => {
        this.roomBusy.set(false);
        this.roomError2.set(fieldErrors(err)['name'] ?? errorMessage(err));
      },
    });
  }
}
