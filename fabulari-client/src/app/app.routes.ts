import { Routes } from '@angular/router';

// Import all your standalone components (Updated paths!)
import { Login} from './components/login/login';
import { Register } from './components/register/register';
import { Dashboard } from './components/dashboard/dashboard';
import { Profile } from './components/profile/profile';
import { AdminQueue } from './components/admin-queue/admin-queue';

export const routes: Routes = [
  // 1. Default Route (Redirects empty path to login)
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  
  // 2. Standard Routes
  { path: 'login', component: Login },
  { path: 'register', component: Register },
  { path: 'dashboard', component: Dashboard },
  { path: 'profile', component: Profile },
  { path: 'admin', component: AdminQueue },

  // 3. Wildcard Route (Catches typos/unknown URLs and sends them to login)
  { path: '**', redirectTo: '/login' } 
];