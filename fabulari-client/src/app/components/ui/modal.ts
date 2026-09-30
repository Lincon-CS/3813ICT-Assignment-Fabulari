import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild, effect } from '@angular/core';

/** Generic accessible modal: <app-modal title="..." (closed)="..."> content </app-modal> */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="overlay" (click)="closed.emit()">
      <div #dialog class="modal" role="dialog" aria-modal="true" [attr.aria-label]="heading()" tabindex="-1" (click)="$event.stopPropagation()" (keydown.escape)="closed.emit()">
        <div class="row spread">
          <h2>{{ heading() }}</h2>
          <button type="button" class="icon-btn" aria-label="Close dialog" (click)="closed.emit()">×</button>
        </div>
        <ng-content />
      </div>
    </div>`,
})
export class Modal {
  readonly heading = input.required<string>();
  readonly closed = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    effect(() => {
      const d = this.dialog();
      if (d) setTimeout(() => d.nativeElement.focus());
    });
  }
}
