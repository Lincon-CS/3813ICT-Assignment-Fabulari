import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { ToastService } from '../../services/toast.service';
import { errorMessage, fieldErrors } from '../../utils/format';
import { Brand } from '../ui/brand';
import { Icon } from '../ui/icon';

/** Sign-in page (email + password). Shows friendly, specific feedback on failure. */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, Brand, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.html',
})
export class Login {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  protected readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
    remember: [true],
  });
  protected readonly showPassword = signal(false);
  protected readonly loading = signal(false);
  protected readonly formError = signal('');
  protected readonly serverErrors = signal<Record<string, string>>({});

  /** Validate on the client first, then call the API. */
  protected submit(): void {
    this.formError.set('');
    this.serverErrors.set({});
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formError.set('Enter a valid email and your password.');
      return;
    }
    const { email, password, remember } = this.form.getRawValue();
    this.loading.set(true);
    this.auth.login(email.trim(), password, remember).subscribe({
      next: () => {
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        void this.router.navigateByUrl(returnUrl && !this.auth.isSuperAdmin() ? returnUrl : this.auth.homeRoute());
      },
      error: (err) => {
        this.loading.set(false);
        this.formError.set(errorMessage(err));
        this.serverErrors.set(fieldErrors(err));
      },
    });
  }

  protected forgot(event: Event): void {
    event.preventDefault();
    this.toast.info('Password resets are handled by the Super Admin. Contact them to get access back.');
  }
}
