const { MAX_IMAGE_BYTES } = require('../config');

const MIME_SIGNATURES = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/gif': [0x47, 0x49, 0x46, 0x38],
};

/**
 * Validate an image supplied as a base64 data URL.
 * Checks the declared type is PNG/JPEG/GIF, the size is under 2MB and that the
 * file's real "magic bytes" match the declared type (so a renamed .exe fails).
 *
 * @param {string} dataUrl e.g. "data:image/png;base64,iVBOR..."
 * @returns {{ok: true, mime: string, buffer: Buffer} | {ok: false, error: string}}
 */
function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return { ok: false, error: 'Image data is missing or malformed.' };
  }
  const commaIdx = dataUrl.indexOf(',');
  const meta = dataUrl.slice(5, commaIdx); // e.g. "image/png;base64"
  const [mime, encoding] = meta.split(';');
  if (commaIdx === -1 || encoding !== 'base64') {
    return { ok: false, error: 'Image data is missing or malformed.' };
  }
  if (!MIME_SIGNATURES[mime]) {
    return { ok: false, error: 'Only PNG, JPEG and GIF images are supported.' };
  }
  const b64 = dataUrl.slice(commaIdx + 1);
  // Reject before decoding if the encoded size alone is clearly too large.
  if (b64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4) {
    return { ok: false, error: 'Images must be smaller than 2MB.' };
  }
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length === 0) return { ok: false, error: 'Image data is empty.' };
  if (buffer.length >= MAX_IMAGE_BYTES) return { ok: false, error: 'Images must be smaller than 2MB.' };
  const sig = MIME_SIGNATURES[mime];
  if (!sig.every((byte, i) => buffer[i] === byte)) {
    return { ok: false, error: 'The file contents do not match the image type.' };
  }
  return { ok: true, mime, buffer };
}

module.exports = { parseImageDataUrl };
