import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES } from '../config';

/** Same rule as the server: 8 to 72 characters (any) with at least one uppercase letter. */
export const PASSWORD_PATTERN = /^(?=.*[A-Z]).{8,72}$/;

/** Angular validator for the password rule. */
export const passwordRule: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value = control.value as string;
  if (!value) return null; // "required" handles empties
  return PASSWORD_PATTERN.test(value) ? null : { passwordRule: true };
};

/** Group-level validator: two controls must hold the same value. */
export function matchFields(first: string, second: string): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const a = group.get(first)?.value as string;
    const b = group.get(second)?.value as string;
    return a && b && a !== b ? { mismatch: true } : null;
  };
}

/** Whole-number age between min and max. */
export function ageRange(min: number, max = 120): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const raw = control.value;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    if (!Number.isInteger(n)) return { ageWhole: true };
    if (n < min) return { ageMin: { min } };
    if (n > max) return { ageMax: { max } };
    return null;
  };
}

/**
 * Validate a chosen image file (PNG/JPEG/GIF, strictly smaller than 2MB).
 * @returns an error message, or null when the file is fine
 */
export function imageFileError(file: { type: string; size: number }): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return 'Only PNG, JPEG and GIF images are supported.';
  if (file.size >= MAX_IMAGE_BYTES) return 'Images must be smaller than 2MB. Choose a smaller one.';
  return null;
}

/** Read a File as a base64 data URL. */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

/** Trim and collapse whitespace in a control value on blur-free forms. */
export function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim();
}
