import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { ToastService } from '../../services/toast.service';
import { errorMessage, fieldErrors } from '../../utils/format';
import { ageRange, imageFileError, matchFields, passwordRule, readFileAsDataUrl } from '../../utils/validators';
import { Brand } from '../ui/brand';
import { Icon } from '../ui/icon';

/** Registration with optional avatar upload; validated on the client and again on the server. */
@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink, Brand, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './register.html',
})
export class Register {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly form = this.fb.nonNullable.group(
    {
      firstName: ['', [Validators.required, Validators.maxLength(40)]],
      lastName: ['', [Validators.required, Validators.maxLength(40)]],
      email: ['', [Validators.required, Validators.email]],
      age: [null as number | null, [Validators.required, ageRange(13)]],
      password: ['', [Validators.required, passwordRule]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: matchFields('password', 'confirmPassword') },
  );
  protected readonly avatar = signal<string | null>(null);
  protected readonly avatarError = signal('');
  protected readonly showPw = signal(false);
  protected readonly loading = signal(false);
  protected readonly formError = signal('');
  protected readonly serverErrors = signal<Record<string, string>>({});

  /** Check the picked file (type + 2MB) before it is ever uploaded. */
  protected async pickAvatar(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const problem = imageFileError(file);
    this.avatarError.set(problem ?? '');
    if (problem) return;
    this.avatar.set(await readFileAsDataUrl(file));
  }

  protected removeAvatar(): void {
    this.avatar.set(null);
    this.avatarError.set('');
  }

  protected submit(): void {
    this.formError.set('');
    this.serverErrors.set({});
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formError.set('Please fix the highlighted fields.');
      return;
    }
    const v = this.form.getRawValue();
    this.loading.set(true);
    this.auth.register({ ...v, email: v.email.trim(), avatar: this.avatar() }).subscribe({
      next: () => {
        this.toast.success('Welcome to Fabulari! Your account is ready.');
        void this.router.navigate(['/discover']);
      },
      error: (err) => {
        this.loading.set(false);
        this.formError.set(errorMessage(err));
        this.serverErrors.set(fieldErrors(err));
      },
    });
  }

  /** Message to show under a field, or ''. Client rules first, then server rules. */
  protected fieldError(name: 'firstName' | 'lastName' | 'email' | 'age' | 'password' | 'confirmPassword'): string {
    const c = this.form.controls[name];
    const e = c.errors;
    if (c.touched && e) {
      if (e['required']) return 'This field is required.';
      if (e['email']) return 'Enter a valid email address.';
      if (e['maxlength']) return 'That is too long (40 characters max).';
      if (e['passwordRule']) return 'Use at least 8 characters, with 1 uppercase letter.';
      if (e['ageWhole']) return 'Age must be a whole number.';
      if (e['ageMin']) return 'You must be at least 13 to join Fabulari.';
      if (e['ageMax']) return 'Enter a valid age.';
    }
    if (name === 'confirmPassword' && c.touched && this.form.errors?.['mismatch']) return 'Passwords do not match.';
    return this.serverErrors()[name] ?? '';
  }
}
