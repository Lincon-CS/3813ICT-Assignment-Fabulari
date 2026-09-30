import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { SocketService } from '../../services/socket.service';
import { ToastService } from '../../services/toast.service';
import { FontSize, ThemeMode } from '../../models';
import { errorMessage, fieldErrors } from '../../utils/format';
import { imageFileError, matchFields, passwordRule, readFileAsDataUrl } from '../../utils/validators';
import { Avatar } from '../ui/avatar';
import { ConfirmService } from '../ui/confirm';
import { Icon } from '../ui/icon';

/** Profile page: personal details, avatar, password change, theme + font size. */
@Component({
  selector: 'app-profile',
  imports: [ReactiveFormsModule, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.html',
})
export class Profile {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly socket = inject(SocketService);
  private readonly notifications = inject(NotificationService);
  protected readonly auth = inject(AuthService);

  private readonly u = this.auth.user()!;
  protected readonly details = this.fb.nonNullable.group({
    firstName: [this.u.firstName, [Validators.required, Validators.maxLength(40)]],
    lastName: [this.u.lastName, [Validators.required, Validators.maxLength(40)]],
  });
  protected readonly pw = this.fb.nonNullable.group(
    {
      oldPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, passwordRule]],
      confirmPassword: ['', Validators.required],
    },
    { validators: matchFields('newPassword', 'confirmPassword') },
  );
  protected readonly showPw = signal(false);
  protected readonly deletePassword = this.fb.nonNullable.control('');
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal('');
  protected readonly savingDetails = signal(false);
  protected readonly savingPw = signal(false);
  protected readonly detailsErrors = signal<Record<string, string>>({});
  protected readonly pwErrors = signal<Record<string, string>>({});
  protected readonly avatarBusy = signal(false);
  protected readonly avatarError = signal('');
  protected readonly mode = computed<ThemeMode>(() => this.auth.user()?.theme.mode ?? 'light');
  protected readonly fontSize = computed<FontSize>(() => this.auth.user()?.theme.fontSize ?? 'md');
  protected readonly fontSizes: { id: FontSize; label: string }[] = [
    { id: 'sm', label: 'Small' },
    { id: 'md', label: 'Medium' },
    { id: 'lg', label: 'Large' },
  ];

  /** Change the theme immediately (applied to the page at once, saved in the background). */
  protected setTheme(mode: ThemeMode, fontSize: FontSize): void {
    const current = this.auth.user();
    if (!current) return;
    this.auth.setUser({ ...current, theme: { mode, fontSize } }); // optimistic
    this.api.updateProfile({ theme: { mode, fontSize } }).subscribe({
      next: (r) => this.auth.setUser(r.user),
      error: (err) => {
        this.auth.setUser(current); // roll back
        this.toast.error(errorMessage(err));
      },
    });
  }

  protected saveDetails(): void {
    this.detailsErrors.set({});
    if (this.details.invalid) {
      this.details.markAllAsTouched();
      return;
    }
    const v = this.details.getRawValue();
    this.savingDetails.set(true);
    this.api.updateProfile({ firstName: v.firstName, lastName: v.lastName }).subscribe({
      next: (r) => {
        this.auth.setUser(r.user);
        this.details.markAsPristine();
        this.savingDetails.set(false);
        this.toast.success('Profile saved.');
      },
      error: (err) => {
        this.savingDetails.set(false);
        this.detailsErrors.set(fieldErrors(err));
        this.toast.error(errorMessage(err));
      },
    });
  }

  protected discardDetails(): void {
    const u = this.auth.user()!;
    this.details.reset({ firstName: u.firstName, lastName: u.lastName });
    this.detailsErrors.set({});
  }

  protected savePassword(): void {
    this.pwErrors.set({});
    if (this.pw.invalid) {
      this.pw.markAllAsTouched();
      return;
    }
    this.savingPw.set(true);
    this.api.changePassword(this.pw.getRawValue()).subscribe({
      next: () => {
        this.savingPw.set(false);
        this.pw.reset({ oldPassword: '', newPassword: '', confirmPassword: '' });
        this.toast.success('Password updated.');
      },
      error: (err) => {
        this.savingPw.set(false);
        this.pwErrors.set(fieldErrors(err));
        this.toast.error(errorMessage(err));
      },
    });
  }

  protected async changePhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const problem = imageFileError(file);
    this.avatarError.set(problem ?? '');
    if (problem) return;
    this.avatarBusy.set(true);
    this.api.setAvatar(await readFileAsDataUrl(file)).subscribe({
      next: (r) => { this.auth.setUser(r.user); this.avatarBusy.set(false); this.toast.success('Photo updated.'); },
      error: (err) => { this.avatarBusy.set(false); this.avatarError.set(errorMessage(err)); },
    });
  }

  protected removePhoto(): void {
    this.avatarBusy.set(true);
    this.api.removeAvatar().subscribe({
      next: (r) => { this.auth.setUser(r.user); this.avatarBusy.set(false); },
      error: (err) => { this.avatarBusy.set(false); this.avatarError.set(errorMessage(err)); },
    });
  }

  /** Permanently delete the account (password + confirmation). The server refuses if you are a community's only admin. */
  protected async deleteAccount(): Promise<void> {
    this.deleteError.set('');
    const password = this.deletePassword.value;
    if (!password) {
      this.deleteError.set('Enter your password to confirm.');
      return;
    }
    const { ok } = await this.confirm.ask({
      title: 'Delete your account?',
      message: 'Your account and messages are removed permanently. This cannot be undone.',
      confirmText: 'Delete my account',
      danger: true,
    });
    if (!ok) return;
    this.deleting.set(true);
    this.api.deleteAccount(password).subscribe({
      next: () => {
        this.socket.disconnect();
        this.notifications.clear();
        this.auth.logout();
        this.toast.success('Your account was deleted.');
      },
      error: (err) => {
        this.deleting.set(false);
        this.deleteError.set(fieldErrors(err)['password'] ?? errorMessage(err));
      },
    });
  }

  /** Error text for a details field (client rules, then server rules). */
  protected detailError(name: 'firstName' | 'lastName'): string {
    const c = this.details.controls[name];
    if (c.touched && c.errors) {
      if (c.errors['required']) return 'This field is required.';
      if (c.errors['maxlength']) return 'Too long (40 characters max).';
    }
    return this.detailsErrors()[name] ?? '';
  }

  protected pwError(name: 'oldPassword' | 'newPassword' | 'confirmPassword'): string {
    const c = this.pw.controls[name];
    if (c.touched && c.errors) {
      if (c.errors['required']) return 'This field is required.';
      if (c.errors['passwordRule']) return 'Use at least 8 characters, with 1 uppercase letter.';
    }
    if (name === 'confirmPassword' && c.touched && this.pw.errors?.['mismatch']) return 'Passwords do not match.';
    return this.pwErrors()[name] ?? '';
  }
}
