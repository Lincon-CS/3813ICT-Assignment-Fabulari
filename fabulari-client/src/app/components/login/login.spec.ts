import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Login } from './login';

describe('Login', () => {
  let fixture: ComponentFixture<Login>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;

  function type(id: string, value: string) {
    const input = el().querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(Login);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  it('renders the email and password fields and the sign in button', () => {
    expect(el().querySelector('#email')).toBeTruthy();
    expect(el().querySelector('#password')).toBeTruthy();
    expect(el().querySelector('button[type=submit]')?.textContent).toContain('Sign In');
  });

  it('does not call the server when the form is empty and shows feedback', () => {
    el().querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    http.expectNone((r) => r.url.endsWith('/auth/login'));
    expect(el().querySelector('.alert.error')?.textContent).toContain('valid email');
  });

  it('shows the server message when credentials are wrong', () => {
    type('email', 'a@b.com');
    type('password', 'nope');
    el().querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne((r) => r.url.endsWith('/auth/login'));
    expect(req.request.body).toEqual({ email: 'a@b.com', password: 'nope' });
    req.flush({ message: 'Incorrect email or password.' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(el().querySelector('.alert.error')?.textContent).toContain('Incorrect email or password.');
  });

  it('toggles password visibility', () => {
    const input = el().querySelector<HTMLInputElement>('#password')!;
    expect(input.type).toBe('password');
    el().querySelector<HTMLButtonElement>('.pw-toggle')!.click();
    fixture.detectChanges();
    expect(input.type).toBe('text');
  });
});
