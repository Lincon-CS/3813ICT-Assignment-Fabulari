import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The Fabulari wordmark: three coloured dots, name and tagline. */
@Component({
  selector: 'app-brand',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="brand" [class.small]="small()" [routerLink]="link()" aria-label="Fabulari - where communities meet">
      <span class="brand-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="brand-name">Fabulari</span>
      <span class="brand-tag">where communities meet</span>
    </a>`,
})
export class Brand {
  readonly small = input(false);
  readonly link = input<string>('/');
}
