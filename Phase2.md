# Fabulari – Phase 2 (Fully functioning application)

**Name:** Lincon **s-number:** s5429353  **Workshop time:** 11am Thursday
**GitHub repo:** https://github.com/Lincon-CS/3813ICT-Assignment-Fabulari/commits/main/ (teaching member added as collaborator)

Course: 3813ICT Full Stack Development – MEAN stack (MongoDB, Express, Angular 20+, Node.js) + Socket.IO.

---

## 1. Overview and specification

Fabulari ("where communities meet") is a real-time community chat. Users discover communities (groups), request to join, and chat in rooms (channels) with text and images. Elevated users manage communities; the Super Admin oversees the whole system.

### 1.1 Roles and permissions

| Role | How obtained | Can do |
|---|---|---|
| **Super Admin** | Created once at first server start (bootstrap); never re-created | Approve/deny group-creation applications and user-deletion reports; delete users and groups; read the activity log. Does **not** take part in chat or join communities. |
| **Group Admin** | Their group-creation application was approved, or another admin appointed them | Everything a User can do, plus for *their* group: edit title/description/age gate/colour theme, approve/deny join, new-room and ban requests from members, ban/unban members, appoint/remove admins, add/remove rooms, escalate a user to the Super Admin for deletion. Cannot delete their own account while they are a group's only admin and it still has other members. |
| **User** | Self-registration | Register, log in, edit profile (name, avatar, theme), browse/search communities, request to join, apply to create a community, chat in joined communities, request a new room, request that a member is banned (with a reason), delete own messages, leave a community, delete own account. |

### 1.2 Functional requirements and assumptions

| # | Requirement / assumption | Where implemented |
|---|---|---|
| R1 | Users register with first name, last name, email (unique, immutable), age, password, optional avatar | `routes/auth.js`, `register` component |
| R2 | Password rule: min 8 characters (any characters, max 72 = bcrypt limit), ≥1 uppercase. Stored as bcrypt hash; never plain text | `lib/validate.js`, `utils/validators.ts` |
| R3 | Minimum age to register is 13; every group has an age gate (All / 13+ / 16+ / 18+ / 21+) enforced on join **and** on every chat action | `routes/groups.js`, `services/messages.js` |
| R4 | Login by email + password; token-based session; "remember me" chooses localStorage vs sessionStorage | `routes/auth.js`, `AuthService` |
| R5 | Repeated failed logins are rate limited (5 per 15 min per email+IP); same error text for unknown email / wrong password | `lib/rateLimit.js` |
| R6 | Group creation is a **request** reviewed by the Super Admin; the applicant becomes group admin | `routes/requests.js`, `services/requests.js` |
| R7 | Joining is a **request** reviewed by that group's admins; outcome is pushed to the requester's inbox | `routes/groups.js` (`/join`), inbox |
| R8 | Group title max 30 chars, description max 250 chars, unique title | validators (client + server), unique index |
| R9 | Every group has ≥1 admin. The last admin cannot leave or be demoted until a successor is appointed; deleting a sole-admin user hands the group to the longest-standing member | `routes/groups.js`, `services/groups.js` |
| R10 | Group admins can ban members (removed at once, blocked from re-joining, kicked from live rooms); bans can be lifted | `routes/groups.js` |
| R11 | Group admins escalate a user for deletion to the Super Admin (a request); the Super Admin can approve, or deny with a message back to the admin, and can also delete users directly. If the Super Admin deletes the sole admin of a group, the longest-standing member becomes admin (so no group is left without one) | `routes/requests.js`, `routes/users.js` |
| R12 | Rooms (channels) belong to a group; admins add/remove them; a group always keeps ≥1 room | `routes/groups.js` |
| R13 | Chat is real time over Socket.IO: text + images (PNG/JPEG/GIF, **smaller than 2MB**), pop-up notices when someone joins/leaves a room. **No character limit** on text. Excluded by the spec and therefore absent: typing indicators, read receipts, threads/replies, clickable links, video/voice, friends list | `sockets.js`, `chat-area` |
| R14 | **Only the last 5 messages of each room are stored on the server**; new joiners see those 5. The browser keeps a local view of everything sent/received during the session (in memory, cleared on logout) | `services/messages.js`, `ChatSessionService`, `utils/session.ts` |
| R15 | Links and HTML in messages are shown as plain text, never rendered | Angular interpolation; test in `messages.test.js` |
| R16 | Users can delete their own messages; deletion is broadcast live | `sockets.js`, `chat-area` |
| R17 | Inbox is separate from chat: incoming requests, outgoing status, system alerts; live badge | `notifications.js`, `inbox` |
| R18 | Super Admin activity log of administrative actions (not chat) with filters | `services/activity.js`, `admin-queue` |
| R19 | Users choose light/dark theme and small/medium/large text; saved on the account. Group admins choose a colour theme (badge + chat-area background tint) for their group | `profile`, `AuthService`, `chat-area` |
| R20 | Profile: edit name, change password (needs old one), change/remove avatar. **Email and age cannot change** (age drives the age gates). No password recovery (create a new account) | `routes/users.js`, `profile` |
| R22 | A user can delete their own account (password required). A group admin who is the **only admin of a group that still has other members must appoint a successor first** (409). The Super Admin account cannot be deleted | `DELETE /users/me`, `profile` |
| R23 | Members can **request a new room** and **request that a member is banned (reason required)**; both go to the group's admins in the inbox (approve/deny, requester is told the outcome) | `routes/groups.js`, `services/requests.js`, `chat-area` |
| R24 | Audit log covers account creation/deletion, name and password changes, group creation/edits, joins/leaves, bans/unbans, room changes and admin deletions; filterable by type | `services/activity.js` |
| R21 | All list endpoints are paginated and searchable so the app scales to large data sets | `GET /groups`, `/users`, `/logs`, `/members`, … |

Out of scope (per the client briefing): password recovery, typing indicators, read receipts, threaded replies, clickable links, video/voice, friends list.

Assumptions: one browser tab per session is typical (multiple tabs work – each has its own socket); the Super Admin has no age gate and cannot be deleted; image data is stored inline (base64) because it is capped at 2MB and only 5 messages per room are retained.

---

## 2. Git strategy

* **History is preserved.** Phase 2 was built on top of the Phase 1 repository: nothing was re-initialised or force-pushed. The Phase 1 submission is tagged `phase1-submission`, so the earlier prototype (JSON-file server, Bootstrap UI) can always be checked out.
* `main` – always the latest integrated work; feature branches are merged with `--no-ff` so each feature shows up as a merge bubble in the history graph.
* One branch per vertical slice of Phase 2:

| Branch | Content |
|---|---|
| `chore/retire-phase1-prototype` | Remove the Phase 1 JSON-file server and obsolete client files |
| `feature/server-foundation` | Server package, config, MongoDB access (native driver), validation, tokens, images |
| `feature/auth-users` | Auth, Super Admin bootstrap, profile, avatars, account deletion |
| `feature/groups-requests` | Groups, membership, bans, rooms, internal request queue, notifications, audit log |
| `feature/realtime-chat` | Socket.IO chat, presence, 5-message retention, images, server wiring, seed data |
| `feature/client-foundation` | Angular config, design system, API/auth/socket services, guards, interceptor |
| `feature/client-pages` | Shared UI, login/register, shell, discover, chat, inbox, community settings, admin console, profile |
| `feature/testing` | Backend suite, Playwright E2E (Angular unit specs are committed with their code) |
| `docs/phase2` | `Phase2.md`, README |

* Small commits with imperative messages ("Add ban endpoint and tests"); code and its tests are committed together where possible.

---

## 3. Running the project

Prerequisites: Node 22+, a local MongoDB (`mongodb://127.0.0.1:27017`).

```bash
# 1. backend (http://localhost:3000)
cd server
npm install
npm start                 # creates the Super Admin on first run
npm run seed              # OPTIONAL demo data (all demo accounts use password Fabulari1)

# 2. frontend (http://localhost:4200)
cd ../fabulari-client
npm install
npm start
```

Super Admin (bootstrap, first start only): `admin@fabulari.com` / `SuperAdmin1` (override with `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` **before the first start**).

Environment variables (server): `PORT`, `MONGO_URL`, `DB_NAME`, `JWT_SECRET`, `CLIENT_ORIGIN`.

Demo seed accounts (after `npm run seed`): `alex.rivers@designers.com` (group admin of Designers Haven), `sarah.c@design.com`, `m.sterling@agency.io`, `vikram@cloudops.net`, `hikari@animefans.jp`, `teen@example.com` (age 15, cannot join 16+/18+ groups).

---

## 4. Data structures (MongoDB – native `mongodb` driver, no Mongoose)

Database `fabulari`. Every document has a string `id` (UUID) used by the API; Mongo's `_id` is never exposed.

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | `id, email, firstName, lastName, age, passwordHash (bcrypt), role: 'user'\|'super_admin', avatar {mime, data(base64)}, avatarVersion, theme {mode, fontSize}, createdAt` | unique `email`, unique `id` |
| `groups` | `id, title, titleLower, description, ageLimit, accent, memberCount, createdBy, createdAt` | unique `id`, unique `titleLower`, `memberCount` |
| `memberships` | `id, groupId, email, role: 'admin'\|'member', joinedAt` | unique `(groupId,email)`, `email` |
| `bans` | `id, groupId, email, reason, bannedBy, createdAt` | unique `(groupId,email)` |
| `channels` | `id, groupId, name, description, createdAt` | unique `id`, `groupId` |
| `messages` | `id, channelId, groupId, senderId, senderEmail, senderName, text, image (data URL\|null), ts (monotonic), createdAt` | `(channelId, ts desc)` |
| `requests` | `id, type: 'group_join'\|'group_create'\|'user_delete'\|'room_create'\|'user_ban', status: 'pending'\|'approved'\|'denied', senderEmail/Id/Name, groupId, groupTitle, groupDescription, ageLimit, accent, message, roomName, roomDescription, targetEmail/Name, reason, resolvedBy, resolutionNote, createdAt, resolvedAt` | unique `id`, `(status,type)`, `senderEmail` |
| `notifications` | `id, userEmail, kind: 'incoming'\|'outgoing'\|'system', title, body, requestId, groupId, read, createdAt` | `(userEmail, createdAt desc)` |
| `logs` | `id, category: 'safety'\|'user'\|'group'\|'system', message, actorEmail, createdAt` | `createdAt desc` |
| `meta` | `key:'bootstrap', at` – marker so the Super Admin bootstrap runs exactly once | – |

**Efficiency vs security choices**

* Membership is a separate collection (not an array inside `groups`/`users`) so groups with thousands of members stay small documents and queries are index-backed; `memberCount` is denormalised for fast sorting.
* Messages are capped per channel by a delete-after-insert step using the `(channelId, ts)` index.
* Passwords: bcrypt. Tokens: HS256 JWT (`lib/token.js`, constant-time signature compare, expiry). The current user is re-read from MongoDB on every request/socket event, so a deleted/banned user loses access immediately.
* Images are validated by declared MIME **and** magic bytes, and size (2MB) on the server; the client validates first.
* Search input is regex-escaped (no ReDoS/NoSQL operator injection); request bodies are picked field by field, never spread into queries.
* API responses use explicit serialisers (`lib/serialize.js`) so hashes/avatar bytes never leak; member emails are visible to group admins only.

---

## 5. REST API

Base URL `http://localhost:3000/api`. JSON in/out. Protected routes need `Authorization: Bearer <token>`.
Errors: `{ "message": "...", "errors": { "field": "..." } }` with status 400 (validation), 401 (no/expired session), 403 (not allowed), 404, 409 (conflict), 413 (too large), 429 (too many attempts).
"Paged" endpoints accept `page` and `limit` and return `{ items, total, page, limit }`.

### Auth
| Method & path | Auth | Body / query | Response |
|---|---|---|---|
| `POST /auth/register` | – | `email, firstName, lastName, age, password, confirmPassword?, avatar? (data URL)` | 201 `{ token, user }` · 400 field errors · 409 email taken |
| `POST /auth/login` | – | `email, password` | 200 `{ token, user }` · 400 · 401 · 429 |
| `GET /auth/me` | user | – | `{ user }` |

### Users / profile
| Method & path | Auth | Description |
|---|---|---|
| `GET /avatars/:id` | – | Avatar image, or a generated initials SVG |
| `PUT /users/me` | user | `firstName?, lastName?, theme? {mode:'light'\|'dark', fontSize:'sm'\|'md'\|'lg'}` (email and age are fixed after registration and ignored) |
| `DELETE /users/me` | user | `{ password }` – delete own account; 409 if you are the only admin of a group that still has other members |
| `PUT /users/me/password` | user | `oldPassword, newPassword, confirmPassword` |
| `PUT /users/me/avatar` | user | `{ avatar: dataURL }` PNG/JPEG/GIF ≤2MB |
| `DELETE /users/me/avatar` | user | Revert to generated avatar |
| `GET /users?q=&page=&limit=` | Super Admin | Paged, searchable user list |
| `DELETE /users/:email` | Super Admin | Delete user (cascade; not the Super Admin) |

### Groups
| Method & path | Auth | Description |
|---|---|---|
| `GET /groups?scope=all\|mine\|recommended&q=&page=&limit=` | user | Paged discovery. Each item includes `isMember, isAdmin, hasPendingRequest, ageEligible` |
| `POST /groups` | Super Admin | Create directly: `title, description, ageLimit, accent, adminEmail` |
| `GET /groups/:id` | member / Super Admin | Group + its channels |
| `PUT /groups/:id` | group admin | `title?, description?, ageLimit?, accent?` |
| `DELETE /groups/:id` | Super Admin | Delete group and all its data |
| `GET /groups/:id/members` | member | Paged; `email` field only for admins |
| `POST /groups/:id/join` | user | `{ message? }` → creates a `group_join` request (403 if banned / under age, 409 if member or pending) |
| `POST /groups/:id/leave` | member | 409 if you are the only admin |
| `POST /groups/:id/admins` | group admin | `{ email }` appoint admin |
| `DELETE /groups/:id/admins/:email` | group admin | Demote (409 for the last admin) |
| `POST /groups/:id/ban` | group admin | `{ email, reason? }` |
| `GET /groups/:id/bans` · `DELETE /groups/:id/bans/:email` | group admin | List / lift bans |
| `GET /groups/:id/channels` | member | Rooms |
| `POST /groups/:id/channels` | group admin | `{ name, description? }` (name normalised to `lower-hyphen`; max 20 rooms) |
| `DELETE /groups/:id/channels/:channelId` | group admin | 409 for the last room |
| `POST /groups/:id/room-requests` | member (non-admin) | `{ name, description? }` → `room_create` request to the group admins |
| `POST /groups/:id/ban-requests` | member | `{ targetId, reason }` → `user_ban` request to the group admins (not for admins, not yourself) |

### Requests
| Method & path | Auth | Description |
|---|---|---|
| `GET /requests?box=incoming\|outgoing&status=&groupId=&page=&limit=` | user | *incoming*: Super Admin → applications + deletion reports; group admin → join, new-room and ban requests of their groups. *outgoing*: your own |
| `POST /requests/group-create` | user | `title, description, ageLimit, accent?` (max 3 pending per user) |
| `POST /requests/user-delete` | group admin | `groupId, targetEmail, reason` |
| `POST /requests/:id/resolve` | reviewer | `{ decision: 'approved'\|'denied', note? }`. Approval performs the action (create group / add member / create room / ban member / delete user); the requester is always notified with the outcome and reason. Atomic: two reviewers cannot both act (409) |

### Notifications and logs
| Method & path | Auth | Description |
|---|---|---|
| `GET /notifications?kind=all\|incoming\|outgoing\|system&page=&limit=` | user | Each item embeds its live `request` so the inbox can show Approve/Deny only while pending |
| `GET /notifications/summary` | user | `{ unread, pendingIncoming }` for the bell |
| `POST /notifications/read-all` · `POST /notifications/:id/read` | user | Mark read |
| `GET /logs?category=all\|safety\|user\|group\|system&page=&limit=` | Super Admin | Activity log |

### Chat history
| Method & path | Auth | Description |
|---|---|---|
| `GET /channels/:channelId/messages` | member (age-eligible) | The last 5 messages |
| `DELETE /channels/:channelId/messages/:messageId` | sender | Delete own message (broadcasts `message:deleted`) |
| `GET /health` | – | `{ status: 'ok' }` |

---

## 6. Socket.IO events

Connect with `io(API_URL, { auth: { token } })`. The token is verified on connection (same JWT as REST); the user is re-read from MongoDB for every sensitive event, so bans, deletions and age changes take effect immediately. Each user is placed in a private room `user:<email>`; chat rooms are `channel:<id>`; community watchers are `group:<id>`.

### Client → server (with acknowledgement `{ ok, error?, … }`)
| Event | Payload | Behaviour |
|---|---|---|
| `channel:join` | `{ channelId }` | Checks membership/age; leaves the previous room; ack `{ ok, messages (last 5), online[] }`; others get `presence:joined` |
| `channel:leave` | – | Leaves the room; others get `presence:left` |
| `message:send` | `{ channelId, text?, image? }` | Validates (image type, size under 2MB, magic bytes; there is no text length limit), stores, applies the 5-message retention, broadcasts `message:new` to everyone in the room. Rate limited (15 per 10 s) |
| `message:delete` | `{ channelId, messageId }` | Sender only; broadcasts `message:deleted` |
| `group:watch` | `{ groupId }` | Members only; subscribe to live room-list/settings changes |

### Server → client
| Event | Payload | Sent when |
|---|---|---|
| `message:new` | message object | A message was posted in the room (text and/or image) |
| `message:deleted` | `{ channelId, messageId }` | A message was deleted |
| `presence:joined` / `presence:left` | `{ channelId, user{id,email,name}, at }` | Someone entered/left a room – **also on tab close / disconnect** |
| `notification:new` | `{ id, kind, title, body, requestId }` | An inbox item was created for this user (join request, decision, ban…) |
| `channel:created` / `channel:deleted` | channel / `{ groupId, channelId }` | Rooms changed (admin added/removed one, or approved a member's room request) |
| `group:updated` / `group:deleted` | `{ groupId }` | Group settings changed / group removed |
| `access:revoked` | `{ groupId }` | You were banned/removed; the socket is pulled out of the group's rooms |

The client (`SocketService`) exposes each event as an RxJS stream, tracks connection state in a signal, and automatically re-joins the open room after a network drop.

---

## 7. Angular architecture

Standalone components, signals for state, OnPush change detection, new control flow (`@if/@for/@switch`), reactive forms, functional guards and interceptor, lazy-free single bundle (small app).

### Routes (`app.routes.ts`)
| Path | Component | Guards |
|---|---|---|
| `/login`, `/register` | `Login`, `Register` | `guestGuard` |
| *(shell)* | `Shell` | `authGuard` |
| `/discover` | `Dashboard` | `memberGuard` |
| `/chat`, `/chat/:groupId`, `/chat/:groupId/:channelId` | `ChatArea` | `memberGuard` |
| `/inbox` | `Inbox` | `memberGuard` |
| `/groups/:groupId/settings` | `GroupSettings` | `memberGuard`, `groupAdminGuard` |
| `/profile` | `Profile` | – |
| `/admin` | `AdminQueue` | `superAdminGuard` |

### Components (`src/app/components`)
| Component | Purpose |
|---|---|
| `login`, `register` | Auth forms with client validation + server error mapping, avatar upload preview |
| `shell` | Header (brand, search, bell badge, account menu), opens the socket, live notification toasts |
| `dashboard` | "Discover Communities": tabs (All/My/Recommended), URL-driven search, pagination, request to join, "Start a community" modal |
| `chat-area` | Community + room sidebar, message log, presence banner/pop-ups, image attach/lightbox, emoji picker, delete own message, members panel with "Report" (ban request), "Request a room", group colour theme, local session history, reconnect handling |
| `inbox` | Notification tabs, approve/deny with reason, mark all read, live updates |
| `group-settings` | Group details form, members (paginated, ban, make/remove admin), rooms, join requests, banned list, escalate deletion, leave |
| `admin-queue` | Super Admin console: applications, deletion reports, activity log (filters, pagination), user search/delete |
| `profile` | Personal details (age read-only), avatar, password change, theme + text size, delete account |
| `ui/*` | `Icon`, `Avatar`, `Brand`, `Modal`, `ToastHost`, `ConfirmHost` (accessible dialogs) |

### Services, guards, interceptor, models
| Item | Responsibility |
|---|---|
| `ApiService` | Every REST call (typed) |
| `AuthService` | Session (token/user signals), remember-me storage, role computeds, theme application to `<html>` |
| `SocketService` | Socket.IO wrapper (streams + ack promises + auto re-join) |
| `ChatSessionService` + `utils/session.ts` | In-memory local view of each room for the session, merged with the server's last 5 |
| `NotificationService` | Bell counters (signals) |
| `ToastService`, `ConfirmService` | App-wide feedback and confirmations |
| `authInterceptor` | Adds the Bearer token; on 401 logs out with a message |
| `auth.guards.ts` | `authGuard, guestGuard, memberGuard, superAdminGuard, groupAdminGuard` |
| `models.ts` | `User, Group, Channel, ChatMessage, Member, AdminRequest, AppNotification, LogEntry, Page<T>` … |
| `utils/format.ts`, `utils/validators.ts` | Pure helpers (time ago, error text, password/age/image validators) |

### Usability, accessibility, creativity
* Design tokens (colour, radius, type) with light/dark themes and three text sizes stored per account.
* Keyboard operable throughout, skip link, labelled inputs, `aria-live` regions for errors/messages/presence, `role="dialog"` modals with focus + Escape, visible focus rings, `prefers-reduced-motion` respected, responsive layouts (mobile slide-over room list).
* Skeleton loaders, empty states, friendly errors, optimistic theme switching, live presence pop-ups, toasts.

---

## 8. Design documents

The storyboards from Phase 1 (`Fabulari.pdf` in the repo: login, register, discover, chat, profile, group admin, inbox, super admin console, tablet chat) are implemented as designed. Revisions made in Phase 2:

| Change | Reason |
|---|---|
| Group admin page is reached from a gear icon in the chat header and on group cards; tabs for Members / Rooms / Requests / **Banned** | Bans must be reversible |
| Inbox Approve/Deny asks for an optional reason (Deny) | Outcome text shown to requester |
| Discover gains a **Start a community** button + modal | Group creation is a request flow |
| Profile gains a **text size** control beside light/dark | Accessibility |
| Chat gains emoji picker, image lightbox, members panel (with Report), Request-a-room, delete-own-message | Usability + member requests required by the spec |
| Chat notice about the server keeping only the last 5 messages | Sets expectations for the retention rule |
| Group colour theme also tints the chat background (not only the badge) | Spec: optional group background colour |
| Super Admin console gains a searchable, paginated **Users** table | Direct user deletion |

---

## 9. Testing

### 9.1 Tools
| Layer | Tool | Location |
|---|---|---|
| Node.js back end (unit, REST, sockets, API-level E2E journey) | Node's built-in `node:test` | `server/test/*.test.js` |
| Angular front end (units, guards, services, components) | Angular unit-test builder with **Vitest** + jsdom | `fabulari-client/src/**/*.spec.ts` |
| Browser end-to-end (real UI ↔ real API ↔ MongoDB, two browsers, sockets) | **Playwright** | `e2e/*.spec.ts` |

The back-end suite runs the real Express routes and real socket handlers against an in-memory stand-in for the MongoDB collections (`test/helpers/fakeDb.js`) and a Socket.IO double (`test/helpers/fakeIo.js`), so it needs no database. Production code always uses the real `mongodb` driver (`src/db.js`).

### 9.2 How to run
```bash
# Back end (from /server)
npm install
npm test

# Front end (from /fabulari-client)
npm install
npm test                # = ng test --watch=false

# Browser E2E (needs MongoDB running; from /e2e)
npm install
npx playwright install chromium
npm test                # starts the API (DB fabulari_e2e) and ng serve automatically
                        # STOP your own `npm start` servers first so the tests use the throw-away database
```

### 9.3 Automated tests
**Back end – 69 tests**

| File | Tests | Covers |
|---|---|---|
| `unit.test.js` | 13 | password (symbols allowed)/email/age/group/room validators, JWT sign/verify/tamper/expiry, image validation (type, magic bytes, strictly under 2MB), rate limiter, timestamps, regex escaping, default avatar |
| `auth.test.js` | 15 | bootstrap runs once, Super Admin login, register validation + hashing + unique email, avatar validation, login errors/lockout, guards (401/403), profile update (immutable email and age), password change, avatar set/delete, bad JSON, symbols in passwords, delete-own-account rules (password, sole-admin block, Super Admin protected, lone admin) |
| `groups.test.js` | 15 | member room requests (approve/deny, live update), member ban requests (rules, approve, log, notify), creation via request, limits + duplicate titles, join approve/deny, age gate, Super Admin cannot join, admin succession rules, settings edit, ban/unban + live kick + log, rooms CRUD, member directory privacy + pagination, discovery search/scopes/pagination, group delete cascade |
| `requests.test.js` | 8 | audit log for name/password changes, a denied deletion sends a status message to the admin, user-deletion escalation and approval, user list/search/delete, sole-admin hand-over, deny + log + notify, notification counters + live push, activity log filters/pagination |
| `messages.test.js` | 6 | 5-message retention (and per channel), message validation (no length limit), links stay plain text, history + delete permissions, Super Admin excluded |
| `sockets.test.js` | 10 | token required, join/leave presence, disconnect presence, text + image broadcast + persistence, send refusals, outsider/Super Admin refused, live delete, new joiner sees last 5, ban pushes user out, live notifications/room changes |
| `e2e.api.test.js` | 1 | Full journey through HTTP + sockets: sign-up → apply → approve → join → chat → delete → ban → log |
| `seed.test.js` | 1 | Demo seed loads and is idempotent |

**Front end (Vitest)**

| File | Tests | Covers |
|---|---|---|
| `utils/format.spec.ts` | 6 | initials, time-ago, age labels, clock time, error → sentence, field errors |
| `utils/validators.spec.ts` | 4 | password rule (symbols allowed), matching fields, age range, image file rule (strictly under 2MB) |
| `utils/session.spec.ts` | 3 | local session history merged with the server's last 5 (keeps older, drops deleted, empty room) |
| `services/toast.service.spec.ts` | 2 | auto-dismiss, max four, manual dismiss |
| `services/socket.service.spec.ts` | 6 | connection signal, event streams, join ack, message payload, offline error, auto re-join after reconnect |
| `guards/auth.guards.spec.ts` | 5 | auth / guest / super-admin / member guards |
| `components/login/login.spec.ts` | 4 | rendering, empty submit feedback, wrong-credentials message, password toggle |
| `components/register/register.spec.ts` | 3 | field errors on empty submit, under-age + weak password, mismatched passwords |

**Browser E2E (Playwright)** – `e2e/fabulari.e2e.spec.ts`: login feedback; route guards redirect; a two-browser journey (register, apply, Super Admin approves, join request approved in inbox, presence, real-time text + image, HTML shown as text, wrong file type refused, delete propagates, ban removes user, activity log); theme persistence.

---

## 10. Known limitations
* No password recovery, by specification (users create a new account).
* Images are stored inline in MongoDB (fine at 2MB × 5 messages per room; GridFS/object storage would be the next step at larger scale).
* Login lockout counters are in server memory (reset on restart; a shared store would be needed for multiple server instances).
