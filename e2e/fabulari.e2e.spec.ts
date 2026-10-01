import { Browser, BrowserContext, Page, expect, test } from '@playwright/test';

/**
 * One story, two real browsers (Alex and Sarah) talking to each other:
 * register -> apply for a community -> Super Admin approves -> join request ->
 * approval -> real-time chat with an image -> presence -> delete -> ban.
 * Unique emails per run so the test can be repeated against the same database.
 */
const run = Date.now();
const alex = { first: 'Alex', last: 'Rivers', email: `alex${run}@e2e.test`, password: 'Password1' };
const sarah = { first: 'Sarah', last: 'Chen', email: `sarah${run}@e2e.test`, password: 'Password1' };
const groupTitle = `Haven ${run}`.slice(0, 30);
// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function newUser(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  return { ctx, page: await ctx.newPage() };
}

async function register(page: Page, u: typeof alex) {
  await page.goto('/register');
  await page.fill('#firstName', u.first);
  await page.fill('#lastName', u.last);
  await page.fill('#email', u.email);
  await page.fill('#age', '25');
  await page.fill('#password', u.password);
  await page.fill('#confirm', u.password);
  await page.click('button[type=submit]');
  await page.waitForURL('**/discover');
}

test.describe.configure({ mode: 'serial' });

test('login form gives feedback for bad input and bad credentials', async ({ page }) => {
  await page.goto('/login');
  await page.click('button[type=submit]');
  await expect(page.locator('.alert.error')).toContainText('valid email');
  await page.fill('#email', 'nobody@e2e.test');
  await page.fill('#password', 'Wrong1234');
  await page.click('button[type=submit]');
  await expect(page.locator('.alert.error')).toContainText('Incorrect email or password');
});

test('guards: signed-out users are redirected to login', async ({ page }) => {
  await page.goto('/inbox');
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login/);
});

test('full community journey with two users in real time', async ({ browser }) => {
  const a = await newUser(browser);
  const s = await newUser(browser);
  const admin = await newUser(browser);

  // 1. both register; registration validates age
  await register(a.page, alex);
  await register(s.page, sarah);

  // 2. Alex applies to create a community
  await a.page.click('text=Start a community');
  await a.page.fill('#g-title', groupTitle);
  await a.page.fill('#g-desc', 'A creative sanctuary for designers.');
  await a.page.click('button:has-text("Send application")');
  await expect(a.page.locator('.toast', { hasText: 'Application sent' })).toBeVisible();

  // 3. Super Admin approves it
  await admin.page.goto('/login');
  await admin.page.fill('#email', 'admin@fabulari.com');
  await admin.page.fill('#password', 'SuperAdmin1');
  await admin.page.click('button[type=submit]');
  await admin.page.waitForURL('**/admin');
  const card = admin.page.locator('.req-card', { hasText: groupTitle });
  await card.locator('button:has-text("Approve")').click();
  await expect(card).toHaveCount(0);

  // 4. Sarah finds the community and asks to join; Alex approves in his inbox
  await s.page.goto(`/discover?q=${encodeURIComponent(groupTitle)}`);
  await s.page.click('button:has-text("Request to Join")');
  await expect(s.page.locator('button:has-text("Request pending")')).toBeVisible();
  await a.page.goto('/inbox');
  await a.page.locator('.notif', { hasText: 'Sarah Chen' }).locator('button:has-text("Approve")').click();
  await expect(a.page.locator('text=Approved').first()).toBeVisible();

  // 5. both open the room; Alex sees Sarah arrive (presence over sockets)
  await a.page.goto('/chat');
  await expect(a.page.locator('.chat-head h2')).toContainText('general');
  await s.page.goto('/chat');
  await expect(a.page.locator('.presence-bar')).toContainText('Sarah Chen joined');

  // 6. real-time text and image messages
  await s.page.fill('#chat-box', 'Hello from Sarah <b>plain</b>');
  await s.page.press('#chat-box', 'Enter');
  await expect(a.page.locator('.msg-text', { hasText: 'Hello from Sarah' })).toBeVisible();
  await expect(a.page.locator('.msg-text b')).toHaveCount(0); // never rendered as HTML
  await s.page.setInputFiles('#chat-file', { name: 'pic.png', mimeType: 'image/png', buffer: PNG });
  await s.page.click('button[aria-label="Send message"]');
  await expect(a.page.locator('.msg-img')).toBeVisible();

  // 7. oversize / wrong type images are refused on the client
  // Wait until Sarah's own image send has fully finished (the composer is empty again), otherwise the
  // late "send OK" handler can clear the error message we are about to trigger.
  await expect(s.page.locator('.msg-img')).toBeVisible();
  await expect(s.page.locator('button[aria-label="Send message"]')).toBeDisabled();
  await s.page.setInputFiles('#chat-file', { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(s.page.locator('.composer-wrap .error')).toContainText('PNG, JPEG and GIF');

  // 8. Sarah deletes her text message; it disappears for Alex too
  await s.page.locator('.msg', { hasText: 'Hello from Sarah' }).hover();
  await s.page.locator('.msg', { hasText: 'Hello from Sarah' }).locator('.msg-del').click();
  await s.page.locator('.modal button:has-text("Delete")').click();
  await expect(a.page.locator('.msg-text', { hasText: 'Hello from Sarah' })).toHaveCount(0);

  // 9. Alex bans Sarah from settings; she is removed from the room
  await a.page.click('a[aria-label="Community settings"]');
  await a.page.locator('.member-row', { hasText: 'Sarah Chen' }).locator('button:has-text("Ban from Group")').click();
  await a.page.fill('#confirm-input', 'Testing the ban flow');
  await a.page.locator('.modal button:has-text("Ban from group")').click();
  await expect(s.page.locator('.toast', { hasText: 'access' })).toBeVisible();

  // 10. Super Admin sees the actions in the activity log
  await admin.page.reload();
  await expect(admin.page.locator('.log-row', { hasText: 'banned' }).first()).toBeVisible();

  await Promise.all([a.ctx.close(), s.ctx.close(), admin.ctx.close()]);
});

test('theme preference is applied and persisted', async ({ page }) => {
  await page.goto('/login');
  await page.fill('#email', alex.email);
  await page.fill('#password', alex.password);
  await page.click('button[type=submit]');
  await page.waitForURL('**/discover');
  await page.goto('/profile');
  await page.click('text=Dark Mode');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
