/** Base URL of the Fabulari backend (Express + Socket.IO). */
export const API_URL = 'http://localhost:3000';

/** Uploaded images (avatars and chat) must be strictly smaller than this: 2MB. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Image types the app accepts. */
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif'];
