# Phase 1 Documentation

Name: Lincon Olde-Olthof
sNumber: s5429353
Workshop Time: Thursday, 11am-1pm

## 1. Project Overview
Fabulari is a real-time, full-stack chat application designed to facilitate seamless communication. Developed using the MEAN stack (MongoDB, Express, Angular 20+, and Node.js) alongside socket.io, the platform supports real-time text and image messaging. The system incorporates a robust role-based access model, granting elevated administrative privileges for user, group, and channel management. The initial bootstrapping process establishes a Super Admin who oversees the platform, including system logging for administrative actions and managing account requests.

## 2. Git Strategy
Version control will be managed through a private GitHub repository, with the teaching staff member added as a collaborator to review frequent commits and progress. The development workflow will follow a structured branching strategy:

*   **`main` Branch:** Reserved strictly for stable, production-ready code. Milestone tags (e.g., `v1.0-phase1-UI`) will be applied to this branch to clearly mark assignment submission points and major feature completions.
*   **`dev` Branch:** The primary active working branch where completed features are integrated and tested before being pushed to `main`.
*   **Feature Branches:** Specific tasks (e.g., `feat/login-ui`, `feat/socket-integration`) will be branched off `dev`. Once a feature is complete, it will be merged back into `dev` via a pull request to maintain a clean and logical commit history. 
*   **Commit Frequency:** Commits will be made regularly at logical save points with clear, descriptive messages to demonstrate appropriate use of the tool throughout the development period.

## 3. Specifications and Assumptions

| Requirement | Description | Type |
| :--- | :--- | :--- |
| **Bootstrapping** | A one-time bootstrapping process runs on initial startup to create the Super Admin account, after which the process is permanently disabled. | Functional |
| **Super Admin Role** | The Super Admin processes group creation requests, assigns initial Group Admins, and executes system-wide user deletions. They do not participate in chat functionalities. | Functional |
| **Group Admin Role** | Group Admins review user join requests, modify group descriptions and age limits, create/remove chat rooms, and can ban users from their specific group. | Functional |
| **Group Admin Succession** | A Group Admin cannot be removed or leave their role without first appointing another user in the group to take over as admin. | Functional |
| **User Role** | Standard users can view a list of all existing groups in the system, request access to join them, and chat in rooms they have been granted access to. | Functional |
| **Admin Request Queues** | Administrative communications (e.g., requesting to join a group, asking to create a group, or requesting a system-wide ban) must be handled via a dedicated internal notification queue, completely separate from the chat interface. | Functional |
| **Authentication Rules** | Passwords must be a minimum of 8 characters, contain at least one uppercase letter, be alphanumeric, and be hashed (e.g., using bcrypt) prior to storage. | Constraint |
| **Unique Identifiers** | A user's email address will act as their unique ID and cannot be changed after registration, though display names can be altered. | Assumption |
| **User Profiles** | Users must have a profile page where they can update their display picture and toggle UI themes (e.g., dark/light mode, font sizes). | Functional |
| **Group Metadata** | Group titles are limited to a maximum of 30 characters, descriptions are limited to 250 characters, and every group must define a minimum age limit. | Constraint |
| **Data Retention (Chat)** | Only the last 5 messages of any chat room are persistently saved to the server. When a user enters a room, they see these 5 messages; all older messages are lost once the active session closes. | Constraint |
| **Message Deletion** | Users can delete their own sent messages. This action must trigger a socket event to dynamically remove the message from the screens of all users currently active in that room. | Functional |
| **Chat Limitations** | The chat only supports text and media; there is no support for voice, video, or threaded replies to specific messages. | Constraint |
| **Media Upload Limits** | File uploads are strictly limited to GIF, JPEG, and PNG formats, with a maximum file size of 2MB per upload. | Constraint |
| **Link Handling** | To prevent malicious linking, any URLs typed into the chat must be ignored by the system and rendered as plain text rather than clickable hyperlinks. | Constraint |
| **Presence Notifications** | Instead of static "online" indicators, the system will broadcast a pop-up notification to all active users in a specific room whenever a user enters or leaves that room. | Functional |
| **System Logging** | All administrative CRUD actions (e.g., adding/removing users from groups, creating users) must be logged. Chat messages are not logged. | Functional |
| **Age Verification** | Age limits for groups are enforced based entirely on self-reported ages provided during user registration; no external verification is required. | Assumption |
| **Social Features** | There is no "friends list" system or direct one-on-one messaging outside of the established group channels. | Constraint |
| **Responsive Design** | The primary layout targets desktop users, but the UI should accommodate responsive scaling down to standard tablet dimensions. | Assumption |
| **Content Moderation** | There is no automatic word censoring or chat filtering required. | Assumption |

## 4. Data Structures
The application utilizes a local `data.json` file for Phase 1 persistent storage. This structure maps directly to the functional requirements, representing users, groups, channels, and the administrative request queue. An example of what it will look like can be seen below.

```json
{
  "users": [
    {
      "email": "admin@fabulari.com",
      "firstName": "Super",
      "lastName": "Admin",
      "age": 35,
      "password": "$2a$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjQGwI72Cq", 
      "role": "Super Admin", 
      "profileImage": "default.png",
      "groups": [101, 102] 
    },
    {
      "email": "groupadmin@fabulari.com",
      "firstName": "Alice",
      "lastName": "Smith",
      "age": 28,
      "password": "$2a$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjQGwI72Cq",
      "role": "Group Admin", 
      "profileImage": "alice_avatar.jpg",
      "groups": [101]
    },
    {
      "email": "user@fabulari.com",
      "firstName": "John",
      "lastName": "Doe",
      "age": 21,
      "password": "$2a$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjQGwI72Cq",
      "role": "User", 
      "profileImage": "john_avatar.jpg",
      "groups": [101]
    }
  ],
  "groups": [
    {
      "id": 101,
      "title": "General Tech Talk", 
      "description": "A place to discuss all things tech.", 
      "ageLimit": 18,
      "suggestedTheme": "dark",
      "groupAdmins": ["groupadmin@fabulari.com"], 
      "members": ["admin@fabulari.com", "groupadmin@fabulari.com", "user@fabulari.com"], 
      "channels": [201, 202] 
    },
    {
      "id": 102,
      "title": "Mobile App Development", 
      "description": "React Native, Swift, and Kotlin discussions.", 
      "ageLimit": 16,
      "suggestedTheme": "light",
      "groupAdmins": ["admin@fabulari.com"], 
      "members": ["admin@fabulari.com"], 
      "channels": [203] 
    }
  ],
  "channels": [
    {
      "id": 201,
      "groupId": 101,
      "name": "frontend-dev"
    },
    {
      "id": 202,
      "groupId": 101,
      "name": "backend-api"
    },
    {
      "id": 203,
      "groupId": 102,
      "name": "react-native-help"
    }
  ],
  "requests": [
    {
      "id": 301,
      "senderEmail": "user@fabulari.com",
      "requestType": "group_join",
      "targetGroupId": 102,
      "status": "pending",
      "timestamp": "2026-08-26T16:00:00Z"
    },
    {
      "id": 302,
      "senderEmail": "groupadmin@fabulari.com",
      "requestType": "group_create",
      "targetGroupId": null,
      "groupTitle": "UI/UX Design",
      "status": "approved",
      "timestamp": "2026-08-25T14:30:00Z"
    }
  ]
}

## 5. Angular Architecture
The frontend will be built using Angular 20+ utilizing Standalone Components (bypassing NgModules) and Signals for state management. 

**Proposed Components (Standalone):**
* `login.component`: Handles authentication and initial bootstrapping if no users exist.
* `register.component`: Captures email, first name, last name, and age.
* `dashboard.component`: Main wrapper containing the group sidebar and active chat/queue area.
* `chat-area.component`: Renders the last 5 messages, handles new messages, and displays enter/leave notifications.
* `profile.component`: Allows users to update their avatar (under 2MB) and toggle UI themes.
* `admin-queue.component`: Displays internal requests. Group Admins see group join requests; Super Admins see group creation and user deletion requests.

**Proposed Services:**
* `auth.service`: Manages login state, permissions, and bcrypt password hashing requirements.
* `socket.service`: Interfaces with socket.io for real-time messaging, deletion broadcasts, and presence pop-ups.
* `api.service`: Handles HTTP requests to the backend Node.js server.

**Proposed Routes:**
* `/login` -> `login.component`
* `/register` -> `register.component`
* `/dashboard` -> `dashboard.component` (Protected)
* `/profile` -> `profile.component` (Protected)
* `/admin` -> `admin-queue.component` (Protected by Admin/Super Admin role)

## 6. Server Endpoints
The backend utilizes Node.js and Express to interact with the local `data.json` file for Phase 1.

**Proposed Endpoints:**
* `POST /api/auth/bootstrap`: Creates the initial Super Admin account (only runs once).
* `POST /api/auth/login`: Authenticates user and returns role data.
* `POST /api/auth/register`: Creates a new standard user (validates age, email, and password complexity).
* `GET /api/users`: Returns all users (Super Admin only).
* `DELETE /api/users/:email`: Deletes a user entirely (Super Admin only).
* `GET /api/groups`: Returns all groups.
* `POST /api/groups`: Creates a new group and assigns the requesting user as Group Admin (Super Admin only).
* `PUT /api/groups/:id`: Updates group description or age limit (Group Admin only).
* `POST /api/requests`: Submits a request to an admin's internal queue.

## 7. Design Documents
[Click here to view the Design Documents/Example of how the application should ideally look](./docs/Fabulari.pdf)