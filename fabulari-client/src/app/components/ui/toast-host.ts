import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../services/toast.service';

/** Renders the toasts held by ToastService. Lives once, in the root component. */
@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" [class]="'toast ' + t.kind" [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
          <span>{{ t.text }}</span>
          <button type="button" aria-label="Dismiss message" (click)="toast.dismiss(t.id)">×</button>
        </div>
      }
    </div>`,
})
export class ToastHost {
  protected readonly toast = inject(ToastService);
}
