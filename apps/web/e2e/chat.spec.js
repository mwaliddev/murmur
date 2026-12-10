import { expect, test } from '@playwright/test';

function unique(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signUp(page, { name, email }) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create one' }).click();
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your rooms' })).toBeVisible();
}

test('two people share a room in real time', async ({ browser }) => {
  const suffix = unique('e2e');
  const roomName = `Project ${suffix}`;

  const adaContext = await browser.newContext();
  const bobContext = await browser.newContext();
  const ada = await adaContext.newPage();
  const bob = await bobContext.newPage();

  await signUp(ada, { name: 'Ada E2E', email: `${suffix}-ada@example.com` });
  await ada.getByRole('button', { name: 'Create a room' }).click();
  await ada.getByLabel('Room name').fill(roomName);
  await ada.getByRole('radio', { name: /Teal/ }).check();
  await ada.getByRole('button', { name: 'Create room' }).click();
  await expect(ada.getByRole('heading', { name: roomName })).toBeVisible();

  await signUp(bob, { name: 'Bob E2E', email: `${suffix}-bob@example.com` });
  await bob.getByRole('button', { name: new RegExp(roomName) }).first().click();
  await bob.getByRole('button', { name: `Join ${roomName}` }).click();

  const adaComposer = ada.getByLabel(`Message ${roomName}`);
  await adaComposer.fill('Hello from Ada, live.');
  await ada.getByRole('button', { name: 'Send message' }).click();
  await expect(bob.getByText('Hello from Ada, live.', { exact: true })).toBeVisible();

  const bobComposer = bob.getByLabel(`Message ${roomName}`);
  await bobComposer.fill('Bob hears you clearly.');
  await bob.getByRole('button', { name: 'Send message' }).click();
  await expect(ada.getByText('Bob hears you clearly.', { exact: true })).toBeVisible();

  await ada.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(ada.locator('html')).toHaveAttribute('data-theme', 'dark');

  await adaContext.close();
  await bobContext.close();
});

test('sign in works and rejects the wrong password', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('alice@murmur.local');
  await page.getByLabel('Password').fill('definitely-wrong-pass');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect.');

  await page.getByLabel('Password').fill('murmur-demo-pass-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Your rooms' })).toBeVisible();
  await expect(page.getByText('Design Critique').first()).toBeVisible();
});
