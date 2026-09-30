/** Shared TypeScript models (mirrors the JSON returned by the REST API). */

export type Role = 'super_admin' | 'group_admin' | 'user';
export type Accent = 'sky' | 'sun' | 'coral' | 'navy';
export type ThemeMode = 'light' | 'dark';
export type FontSize = 'sm' | 'md' | 'lg';

export interface Theme {
  mode: ThemeMode;
  fontSize: FontSize;
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  age: number;
  role: Role;
  avatarUrl: string;
  hasAvatar: boolean;
  theme: Theme;
  createdAt: string;
}

export interface Group {
  id: string;
  title: string;
  description: string;
  ageLimit: number;
  accent: Accent;
  memberCount: number;
  createdAt: string;
  isMember: boolean;
  isAdmin: boolean;
  hasPendingRequest: boolean;
  ageEligible: boolean;
}

export interface Channel {
  id: string;
  groupId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderEmail: string;
  senderName: string;
  text: string;
  image: string | null;
  createdAt: string;
}

export interface Member {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string;
  isAdmin: boolean;
  joinedAt: string;
  /** Only present when the viewer is a group admin. */
  email?: string;
}

export type RequestType = 'group_join' | 'group_create' | 'user_delete' | 'room_create' | 'user_ban';
export type RequestStatus = 'pending' | 'approved' | 'denied';

export interface AdminRequest {
  id: string;
  type: RequestType;
  status: RequestStatus;
  senderEmail: string;
  senderName: string;
  senderAvatarUrl: string | null;
  groupId: string | null;
  groupTitle: string | null;
  groupDescription: string | null;
  ageLimit: number | null;
  accent: Accent | null;
  message: string;
  targetEmail: string | null;
  targetName: string | null;
  roomName: string | null;
  roomDescription: string | null;
  reason: string;
  resolvedBy: string | null;
  resolutionNote: string;
  createdAt: string;
  resolvedAt: string | null;
}

export type NotificationKind = 'incoming' | 'outgoing' | 'system';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  request: AdminRequest | null;
}

export type LogCategory = 'safety' | 'user' | 'group' | 'system';

export interface LogEntry {
  id: string;
  category: LogCategory;
  message: string;
  actorEmail: string | null;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/** Error body returned by the API. */
export interface ApiErrorBody {
  message: string;
  errors?: Record<string, string>;
}

/** Result of joining a chat room over the socket. */
export interface JoinResult {
  ok: boolean;
  error?: string;
  messages?: ChatMessage[];
  online?: string[];
}

export interface PresenceEvent {
  channelId: string;
  user: { id: string; email: string; name: string };
  at: string;
}
