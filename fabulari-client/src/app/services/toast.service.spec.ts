import { TestBed } from '@angular/core/testing';
import { ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;
  beforeEach(() => {
    vi.useFakeTimers();
    service = TestBed.inject(ToastService);
  });
  afterEach(() => vi.useRealTimers());

  it('shows a toast and removes it after its timeout', () => {
    service.success('Saved');
    expect(service.toasts().length).toBe(1);
    expect(service.toasts()[0].kind).toBe('success');
    vi.advanceTimersByTime(5000);
    expect(service.toasts().length).toBe(0);
  });

  it('keeps at most four toasts and can dismiss one manually', () => {
    for (let i = 0; i < 6; i++) service.info(`m${i}`);
    expect(service.toasts().length).toBe(4);
    service.dismiss(service.toasts()[0].id);
    expect(service.toasts().length).toBe(3);
  });
});
