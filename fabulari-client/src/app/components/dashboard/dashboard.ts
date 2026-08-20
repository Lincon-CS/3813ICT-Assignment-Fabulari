import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard.html', 
})
export class Dashboard implements OnInit {
  groups: any[] = [];

  constructor(private http: HttpClient, private router: Router) {}

  // This runs automatically when the page loads
  ngOnInit() {
    this.fetchGroups();
  }

  fetchGroups() {
    this.http.get('http://localhost:3000/api/groups').subscribe({
      next: (data: any) => {
        this.groups = data;
      },
      error: (err) => console.error('Error fetching groups:', err)
    });
  }

  logout() {
    // We will eventually clear the user session here
    this.router.navigate(['/login']);
  }
}