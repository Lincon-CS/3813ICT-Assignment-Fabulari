import { ChangeDetectionStrategy, Component, ElementRef, Injectable, effect, inject, signal, viewChild } from '@angular/core';

/** Options for a confirmation dialog. */
export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  /** When set, shows a text box (e.g. "reason") and returns its value. */
  inputLabel?: string;
  inputRequired?: boolean;
}

/** Result: false/null when cancelled, otherwise true or the typed text. */
export type ConfirmResult = { ok: boolean; text: string };

/** Ask the user to confirm an action: `await confirm.ask({...})`. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<(ConfirmOptions & { resolve: (r: ConfirmResult) => void }) | null>(null);

  ask(options: ConfirmOptions): Promise<ConfirmResult> {
    return new Promise((resolve) => this.current.set({ ...options, resolve }));
  }
}

/** Accessible modal dialog host (focus moves into it; Escape cancels). */
@Component({
  selector: 'app-confirm-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (svc.current(); as c) {
      <div class="overlay" (click)="close(false)" (keydown.escape)="close(false)">
        <div class="modal" role="alertdialog" aria-modal="true" [attr.aria-label]="c.title" (click)="$event.stopPropagation()" (keydown.escape)="close(false)">
          <h2>{{ c.title }}</h2>
          <p class="muted">{{ c.message }}</p>
          @if (c.inputLabel) {
            <div class="field mt">
              <label for="confirm-input">{{ c.inputLabel }}</label>
              <textarea #box id="confirm-input" class="input" rows="3" maxlength="250" [value]="text()" (input)="text.set($any($event.target).value)"></textarea>
            </div>
          }
          <div class="footer">
            <button type="button" class="btn ghost" (click)="close(false)">Cancel</button>
            <button #ok type="button" class="btn" [class.danger]="c.danger" [disabled]="c.inputRequired && text().trim().length < 3" (click)="close(true)">{{ c.confirmText || 'Confirm' }}</button>
          </div>
        </div>
      </div>
    }`,
})
export class ConfirmHost {
  protected readonly svc = inject(ConfirmService);
  protected readonly text = signal('');
  private readonly okBtn = viewChild<ElementRef<HTMLButtonElement>>('ok');
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');

  constructor() {
    effect(() => {
      // Focus the text box (or the confirm button) when a dialog opens.
      const target = this.box() ?? this.okBtn();
      if (target) setTimeout(() => target.nativeElement.focus());
    });
  }

  protected close(ok: boolean): void {
    const c = this.svc.current();
    if (!c) return;
    const text = this.text();
    this.text.set('');
    this.svc.current.set(null);
    c.resolve({ ok, text });
  }
}
