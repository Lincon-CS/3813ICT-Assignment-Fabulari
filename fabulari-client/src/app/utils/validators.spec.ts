import { FormControl, FormGroup } from '@angular/forms';
import { ageRange, imageFileError, matchFields, passwordRule } from './validators';

describe('form validators', () => {
  it('password rule: 8+ characters (any) with an uppercase letter', () => {
    expect(passwordRule(new FormControl('Password1'))).toBeNull();
    expect(passwordRule(new FormControl('password1'))).toEqual({ passwordRule: true });
    expect(passwordRule(new FormControl('Pass1'))).toEqual({ passwordRule: true });
    expect(passwordRule(new FormControl('Passw0rd!?'))).toBeNull(); // symbols are allowed
    expect(passwordRule(new FormControl(''))).toBeNull(); // "required" handles empty
  });

  it('matchFields flags different values only when both are filled', () => {
    const validator = matchFields('a', 'b');
    expect(validator(new FormGroup({ a: new FormControl('x'), b: new FormControl('y') }))).toEqual({ mismatch: true });
    expect(validator(new FormGroup({ a: new FormControl('x'), b: new FormControl('x') }))).toBeNull();
    expect(validator(new FormGroup({ a: new FormControl('x'), b: new FormControl('') }))).toBeNull();
  });

  it('ageRange enforces whole numbers within limits', () => {
    const v = ageRange(13);
    expect(v(new FormControl(24))).toBeNull();
    expect(v(new FormControl(12))).toEqual({ ageMin: { min: 13 } });
    expect(v(new FormControl(20.5))).toEqual({ ageWhole: true });
    expect(v(new FormControl(121))).toEqual({ ageMax: { max: 120 } });
    expect(v(new FormControl(null))).toBeNull();
  });

  it('imageFileError accepts PNG/JPEG/GIF strictly under 2MB only', () => {
    expect(imageFileError({ type: 'image/png', size: 1000 })).toBeNull();
    expect(imageFileError({ type: 'image/gif', size: 2 * 1024 * 1024 - 1 })).toBeNull();
    expect(imageFileError({ type: 'image/gif', size: 2 * 1024 * 1024 })).toMatch(/smaller than 2MB/); // exactly 2MB is not "less than 2MB"
    expect(imageFileError({ type: 'image/webp', size: 1000 })).toMatch(/PNG, JPEG and GIF/);
    expect(imageFileError({ type: 'image/jpeg', size: 3 * 1024 * 1024 })).toMatch(/2MB/);
  });
});
