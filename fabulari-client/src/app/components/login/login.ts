import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './login.html', 
})
export class Login {
  email = '';
  password = '';

  constructor(private http: HttpClient, private router: Router) {}

  onLogin() {
    const payload = { email: this.email, password: this.password };
    this.http.post('http://localhost:3000/api/auth/login', payload).subscribe({
      next: (res: any) => {
        alert('Login Successful!');
        // Store user role in localStorage or a Signal here later
        this.router.navigate(['/dashboard']);
      },
      error: (err) => alert('Login Failed: ' + err.error.message)
    });
  }

  onBootstrap() {
    this.http.post('http://localhost:3000/api/auth/bootstrap', {}).subscribe({
      next: (res: any) => alert(res.message),
      error: (err) => alert(err.error.message)
    });
  }
}