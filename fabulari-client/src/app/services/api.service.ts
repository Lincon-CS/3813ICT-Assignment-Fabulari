import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_URL } from '../config';
import {
  AdminRequest, AppNotification, Channel, ChatMessage, Group, LogCategory, LogEntry,
  Member, NotificationKind, Page, RequestStatus, Theme, User,
} from '../models';

/** Fields of a group that a group admin can edit. */
export interface GroupUpdate {
  title?: string;
  description?: string;
  ageLimit?: number;
  accent?: string;
}

/** Body of a "create group" application. */
export interface GroupApplication {
  title: string;
  description: string;
  ageLimit: number;
  accent: string;
}

/** Build HttpParams while skipping empty values. */
function params(values: Record<string, string | number | undefined | null>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  }
  return p;
}

/** Every REST call the client makes. Components never build URLs themselves. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_URL}/api`;

  // ---------- auth ----------
  login(email: string, password: string): Observable<{ token: string; user: User }> {
    return this.http.post<{ token: string; user: User }>(`${this.base}/auth/login`, { email, password });
  }

  register(body: Record<string, unknown>): Observable<{ token: string; user: User }> {
    return this.http.post<{ token: string; user: User }>(`${this.base}/auth/register`, body);
  }

  me(): Observable<{ user: User }> {
    return this.http.get<{ user: User }>(`${this.base}/auth/me`);
  }

  // ---------- profile ----------
  updateProfile(body: { firstName?: string; lastName?: string; theme?: Theme }): Observable<{ user: User }> {
    return this.http.put<{ user: User }>(`${this.base}/users/me`, body);
  }

  changePassword(body: { oldPassword: string; newPassword: string; confirmPassword: string }): Observable<{ message: string }> {
    return this.http.put<{ message: string }>(`${this.base}/users/me/password`, body);
  }

  /** Delete your own account (needs the password; a sole admin must appoint a successor first). */
  deleteAccount(password: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/users/me`, { body: { password } });
  }

  setAvatar(avatar: string): Observable<{ user: User }> {
    return this.http.put<{ user: User }>(`${this.base}/users/me/avatar`, { avatar });
  }

  removeAvatar(): Observable<{ user: User }> {
    return this.http.delete<{ user: User }>(`${this.base}/users/me/avatar`);
  }

  // ---------- super admin: users / logs ----------
  listUsers(q: string, page: number, limit = 10): Observable<Page<User>> {
    return this.http.get<Page<User>>(`${this.base}/users`, { params: params({ q, page, limit }) });
  }

  deleteUser(email: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/users/${encodeURIComponent(email)}`);
  }

  logs(category: LogCategory | 'all', page: number, limit = 12): Observable<Page<LogEntry>> {
    return this.http.get<Page<LogEntry>>(`${this.base}/logs`, { params: params({ category, page, limit }) });
  }

  // ---------- groups ----------
  listGroups(opts: { scope: 'all' | 'mine' | 'recommended'; q?: string; page?: number; limit?: number }): Observable<Page<Group>> {
    return this.http.get<Page<Group>>(`${this.base}/groups`, { params: params({ scope: opts.scope, q: opts.q, page: opts.page ?? 1, limit: opts.limit ?? 12 }) });
  }

  getGroup(id: string): Observable<{ group: Group; channels: Channel[] }> {
    return this.http.get<{ group: Group; channels: Channel[] }>(`${this.base}/groups/${id}`);
  }

  updateGroup(id: string, body: GroupUpdate): Observable<{ group: Group }> {
    return this.http.put<{ group: Group }>(`${this.base}/groups/${id}`, body);
  }

  deleteGroup(id: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/groups/${id}`);
  }

  members(id: string, page: number, limit = 20): Observable<Page<Member>> {
    return this.http.get<Page<Member>>(`${this.base}/groups/${id}/members`, { params: params({ page, limit }) });
  }

  requestToJoin(id: string, message = ''): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/groups/${id}/join`, { message });
  }

  leaveGroup(id: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/groups/${id}/leave`, {});
  }

  appointAdmin(id: string, email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/groups/${id}/admins`, { email });
  }

  removeAdmin(id: string, email: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/groups/${id}/admins/${encodeURIComponent(email)}`);
  }

  ban(id: string, email: string, reason: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/groups/${id}/ban`, { email, reason });
  }

  bans(id: string): Observable<{ items: { email: string; reason: string; createdAt: string }[] }> {
    return this.http.get<{ items: { email: string; reason: string; createdAt: string }[] }>(`${this.base}/groups/${id}/bans`);
  }

  unban(id: string, email: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/groups/${id}/bans/${encodeURIComponent(email)}`);
  }

  /** A member asks the group admins for a new room. */
  requestRoom(id: string, name: string, description = ''): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/groups/${id}/room-requests`, { name, description });
  }

  /** A member asks the group admins to ban another member (reason required). */
  requestBan(id: string, targetId: string, reason: string): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/groups/${id}/ban-requests`, { targetId, reason });
  }

  createChannel(id: string, name: string): Observable<{ channel: Channel }> {
    return this.http.post<{ channel: Channel }>(`${this.base}/groups/${id}/channels`, { name });
  }

  deleteChannel(id: string, channelId: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/groups/${id}/channels/${channelId}`);
  }

  // ---------- requests ----------
  listRequests(opts: { box: 'incoming' | 'outgoing'; status?: RequestStatus; groupId?: string; page?: number; limit?: number }): Observable<Page<AdminRequest>> {
    return this.http.get<Page<AdminRequest>>(`${this.base}/requests`, {
      params: params({ box: opts.box, status: opts.status, groupId: opts.groupId, page: opts.page ?? 1, limit: opts.limit ?? 20 }),
    });
  }

  applyForGroup(body: GroupApplication): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/requests/group-create`, body);
  }

  reportUser(body: { groupId: string; targetEmail: string; reason: string }): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/requests/user-delete`, body);
  }

  resolveRequest(id: string, decision: 'approved' | 'denied', note = ''): Observable<{ request: AdminRequest }> {
    return this.http.post<{ request: AdminRequest }>(`${this.base}/requests/${id}/resolve`, { decision, note });
  }

  // ---------- notifications ----------
  notifications(kind: NotificationKind | 'all', page: number, limit = 15): Observable<Page<AppNotification> & { unread: number; pendingIncoming: number }> {
    return this.http.get<Page<AppNotification> & { unread: number; pendingIncoming: number }>(`${this.base}/notifications`, {
      params: params({ kind, page, limit }),
    });
  }

  notificationSummary(): Observable<{ unread: number; pendingIncoming: number }> {
    return this.http.get<{ unread: number; pendingIncoming: number }>(`${this.base}/notifications/summary`);
  }

  markAllRead(): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/notifications/read-all`, {});
  }

  // ---------- chat history (live chat itself uses sockets) ----------
  history(channelId: string): Observable<{ items: ChatMessage[] }> {
    return this.http.get<{ items: ChatMessage[] }>(`${this.base}/channels/${channelId}/messages`);
  }
}
