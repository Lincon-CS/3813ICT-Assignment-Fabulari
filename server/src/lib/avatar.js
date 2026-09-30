const PALETTE = ['#6db3f8', '#f5c542', '#f7736c', '#1a2b4b', '#5fbf9f', '#a78bfa'];

/**
 * Build a friendly default avatar (initials on a coloured circle) as SVG so
 * users without a photo still get a distinct picture.
 */
function defaultAvatarSvg(user) {
  const initials = `${(user.firstName || '?')[0]}${(user.lastName || '')[0] || ''}`.toUpperCase();
  let hash = 0;
  for (const ch of String(user.id || user.email || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const bg = PALETTE[hash % PALETTE.length];
  const fg = bg === '#f5c542' ? '#1a2b4b' : '#ffffff';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">` +
    `<circle cx="48" cy="48" r="48" fill="${bg}"/>` +
    `<text x="48" y="48" dy=".35em" text-anchor="middle" font-family="Inter, Arial, sans-serif" ` +
    `font-size="36" font-weight="600" fill="${fg}">${initials.replace(/[<&>]/g, '')}</text></svg>`
  );
}

module.exports = { defaultAvatarSvg };
