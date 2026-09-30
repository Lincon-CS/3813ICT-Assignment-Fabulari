import { Injectable, signal } from '@angular/core';

export type ToastKind = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

/** App-wide toast messages (shown by <app-toast-host>). State is a signal. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;
  /** Currently visible toasts. */
  readonly toasts = signal<Toast[]>([]);

  success(text: string): void {
    this.show('success', text);
  }

  error(text: string): void {
    this.show('error', text, 7000);
  }

  info(text: string): void {
    this.show('info', text);
  }

  /** Show a toast and remove it automatically after `ms` milliseconds. */
  show(kind: ToastKind, text: string, ms = 4500): void {
    const id = this.nextId++;
    this.toasts.update((list) => [...list.slice(-3), { id, kind, text }]);
    setTimeout(() => this.dismiss(id), ms);
  }

  /** Remove a toast now. */
  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
