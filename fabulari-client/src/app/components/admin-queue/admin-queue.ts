import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-admin-queue',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './admin-queue.html',
})
export class AdminQueue implements OnInit {
  requests: any[] = [];

  constructor(private http: HttpClient) {}

  ngOnInit() {
    this.fetchRequests();
  }

  fetchRequests() {
    this.http.get('http://localhost:3000/api/requests').subscribe({
      next: (data: any) => {
        this.requests = data;
      },
      error: (err) => console.error('Error fetching admin requests:', err)
    });
  }

  handleRequest(id: number, status: string) {
    this.http.post(`http://localhost:3000/api/requests/${id}/status`, { status }).subscribe({
      next: () => {
        alert('Request updated successfully');
        this.fetchRequests(); // Refresh the list
      },
      error: (err) => alert('Error updating status: ' + err.error.message)
    });
  }
}