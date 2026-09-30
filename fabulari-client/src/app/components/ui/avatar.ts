import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { API_URL } from '../../config';

/**
 * A user's picture. `src` is an API-relative path (/api/avatars/:id); the
 * server returns a generated initials avatar when no photo was uploaded.
 */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<img class="avatar" [src]="url()" [alt]="alt()" [style.width.px]="size()" [style.height.px]="size()" />`,
  styles: [':host{display:inline-flex;flex:none}'],
})
export class Avatar {
  readonly src = input<string | null>(null);
  readonly alt = input<string>('');
  readonly size = input<number>(40);
  protected readonly url = computed(() => {
    const s = this.src();
    if (!s) return '';
    return s.startsWith('http') || s.startsWith('data:') ? s : API_URL + s;
  });
}
