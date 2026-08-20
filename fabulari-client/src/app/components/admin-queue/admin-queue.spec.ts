import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdminQueue } from './admin-queue';

describe('AdminQueue', () => {
  let component: AdminQueue;
  let fixture: ComponentFixture<AdminQueue>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminQueue],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminQueue);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
