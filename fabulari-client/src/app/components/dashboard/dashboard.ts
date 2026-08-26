import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './dashboard.html', 
})
export class Dashboard implements OnInit {
  groups: any[] = [];
  channels: any[] = []; // All channels from the database
  groupChannels: any[] = []; // Filtered channels for the selected group
  
  newGroup = { title: '', description: '', ageLimit: null };
  newChannelName = ''; // Tracks the new channel input

  selectedGroup: any = null;
  selectedChannel: any = null;

  // Chat tracking
  messages: { sender: string, text: string }[] = [];
  newMessageText = '';
  currentUser = '';

  constructor(private http: HttpClient, private router: Router) {}

  ngOnInit() {
    const userSession = localStorage.getItem('user');
    if (!userSession) {
      this.router.navigate(['/login']);
      return;
    }
    this.currentUser = JSON.parse(userSession).email; // Get logged-in user
    this.fetchGroups();
    this.fetchChannels();
  }

  fetchGroups() {
    this.http.get('http://localhost:3000/api/groups').subscribe({
      next: (data: any) => this.groups = data,
      error: (err) => console.error(err)
    });
  }

  fetchChannels() {
    this.http.get('http://localhost:3000/api/channels').subscribe({
      next: (data: any) => {
        this.channels = data;
        if (this.selectedGroup) {
          this.groupChannels = this.channels.filter(c => c.groupId === this.selectedGroup.id);
        }
      },
      error: (err) => console.error(err)
    });
  }

  createGroup() {
    this.http.post('http://localhost:3000/api/groups', this.newGroup).subscribe({
      next: () => {
        alert('Group Created!');
        this.fetchGroups(); 
        this.newGroup = { title: '', description: '', ageLimit: null }; 
      },
      error: (err) => console.error(err)
    });
  }

  createChannel() {
    if (!this.newChannelName.trim()) return;
    const payload = { groupId: this.selectedGroup.id, name: this.newChannelName };
    
    this.http.post('http://localhost:3000/api/channels', payload).subscribe({
      next: () => {
        this.newChannelName = ''; // Clear input
        this.fetchChannels(); // Refresh channel list
      },
      error: (err) => console.error(err)
    });
  }

  selectGroup(group: any) {
    this.selectedGroup = group;
    this.selectedChannel = null;
    this.groupChannels = this.channels.filter(c => c.groupId === group.id);
  }

  selectChannel(channel: any) {
    this.selectedChannel = channel;
    // Load a mock welcome message when joining a channel
    this.messages = [
      { sender: 'System', text: `Welcome to the ${channel.name} channel!` }
    ];
  }

  sendMessage() {
    if (!this.newMessageText.trim()) return;
    
    // Add message to the UI locally
    this.messages.push({
      sender: this.currentUser,
      text: this.newMessageText
    });
    
    this.newMessageText = ''; // Clear input box
  }

  logout() {
    localStorage.removeItem('user');
    this.router.navigate(['/login']);
  }
}