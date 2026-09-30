import { Routes } from '@angular/router';
import { authGuard, groupAdminGuard, guestGuard, memberGuard, superAdminGuard } from './guards/auth.guards';
import { AdminQueue } from './components/admin-queue/admin-queue';
import { ChatArea } from './components/chat-area/chat-area';
import { Dashboard } from './components/dashboard/dashboard';
import { GroupSettings } from './components/group-settings/group-settings';
import { Inbox } from './components/inbox/inbox';
import { Login } from './components/login/login';
import { Profile } from './components/profile/profile';
import { Register } from './components/register/register';
import { Shell } from './components/shell/shell';

/**
 * Route table. Guards:
 *  - guestGuard      : login/register only for signed-out users
 *  - authGuard       : everything inside the shell needs a session
 *  - memberGuard     : chat/discover/inbox are not for the Super Admin
 *  - superAdminGuard : the admin console
 *  - groupAdminGuard : community settings (admins of that group only)
 */
export const routes: Routes = [
  { path: '', redirectTo: 'discover', pathMatch: 'full' },
  { path: 'login', component: Login, canActivate: [guestGuard], title: 'Sign in - Fabulari' },
  { path: 'register', component: Register, canActivate: [guestGuard], title: 'Join Fabulari' },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: 'discover', component: Dashboard, canActivate: [memberGuard], title: 'Discover communities - Fabulari' },
      { path: 'chat', component: ChatArea, canActivate: [memberGuard], title: 'Chat - Fabulari' },
      { path: 'chat/:groupId', component: ChatArea, canActivate: [memberGuard], title: 'Chat - Fabulari' },
      { path: 'chat/:groupId/:channelId', component: ChatArea, canActivate: [memberGuard], title: 'Chat - Fabulari' },
      { path: 'inbox', component: Inbox, canActivate: [memberGuard], title: 'Inbox - Fabulari' },
      { path: 'groups/:groupId/settings', component: GroupSettings, canActivate: [memberGuard, groupAdminGuard], title: 'Community settings - Fabulari' },
      { path: 'profile', component: Profile, title: 'Profile - Fabulari' },
      { path: 'admin', component: AdminQueue, canActivate: [superAdminGuard], title: 'Admin console - Fabulari' },
    ],
  },
  { path: '**', redirectTo: 'discover' },
];
