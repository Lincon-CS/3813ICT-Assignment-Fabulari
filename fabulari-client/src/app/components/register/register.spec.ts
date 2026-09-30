import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Register } from './register';

describe('Register', () => {
  let fixture: ComponentFixture<Register>;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(Register);
    fixture.detectChanges();
  });

  it('shows field level errors on an empty submit', () => {
    el().querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    expect(el().querySelectorAll('.error').length).toBeGreaterThan(0);
    expect(el().textContent).toContain('Please fix the highlighted fields.');
  });

  it('rejects an under-age user and a weak password on the client', () => {
    const c = fixture.componentInstance as unknown as { form: import('@angular/forms').FormGroup };
    c.form.patchValue({ firstName: 'A', lastName: 'B', email: 'a@b.com', age: 12, password: 'weak', confirmPassword: 'weak' });
    expect(c.form.controls['age'].errors?.['ageMin']).toBeTruthy();
    expect(c.form.controls['password'].errors?.['passwordRule']).toBeTruthy();
  });

  it('detects mismatched passwords', () => {
    const c = fixture.componentInstance as unknown as { form: import('@angular/forms').FormGroup };
    c.form.patchValue({ password: 'Password1', confirmPassword: 'Password2' });
    expect(c.form.errors?.['mismatch']).toBe(true);
  });
});
