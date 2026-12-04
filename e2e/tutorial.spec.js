// The tutorial (PBI-20) and the column of buttons of the map end to end: the real frontend and backend
// with the mini-dataset and the fake services, as the happy path (#161, ADR-034). The assistant button
// (PBI-22, #222), «3D» and the wind button (#223) are in one column under the zoom, the tutorial points
// at each of them, and on a phone the column covers neither the header, the weather nor the panel.
import { expect, test } from '@playwright/test';

import { FRONTEND_PORT } from './environment.js';

// 1×1 transparent PNG for the OpenStreetMap tiles: the map is drawn without internet.
const EMPTY_TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

async function blockExternalRequests(page) {
  await page.route('**/*', (route) => {
    const { hostname, port } = new URL(route.request().url());
    if (hostname === '127.0.0.1' && Number(port) === FRONTEND_PORT) return route.continue();
    return route.abort();
  });
  await page.route(/^https:\/\/[abc]\.tile\.openstreetmap\.org\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: EMPTY_TILE })
  );
}

async function signUp(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Regístrate' }).click();
  await page.getByLabel('Nombre').fill('Prueba Tutorial');
  await page
    .getByLabel('Correo electrónico')
    .fill(`e2e-tour-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`);
  await page
    .getByLabel('Contraseña', { exact: true })
    .fill(`e2e-${Math.random().toString(36).slice(2)}`);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
}

const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// The highlight of the tutorial covers the element it points at (once it stops moving: it slides
// from one step to the next).
async function expectHighlighted(page, locator) {
  await expect(async () => {
    const highlight = await page.locator('.guided-tour-highlight').boundingBox();
    const target = await locator.boundingBox();
    expect(highlight).not.toBeNull();
    expect(target).not.toBeNull();
    expect(highlight.x).toBeLessThanOrEqual(target.x + 1);
    expect(highlight.y).toBeLessThanOrEqual(target.y + 1);
    expect(highlight.x + highlight.width).toBeGreaterThanOrEqual(target.x + target.width - 1);
    expect(highlight.y + highlight.height).toBeGreaterThanOrEqual(target.y + target.height - 1);
  }).toPass({ timeout: 5_000 });
}

// «Siguiente» until the step with that title, one step at a time (the steps depend on the screen).
async function goToStep(page, title, stepsLeft = 12) {
  if (await page.getByRole('dialog', { name: title }).isVisible()) return;
  if (!stepsLeft) throw new Error(`El tutorial no llega al paso «${title}»`);
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await goToStep(page, title, stepsLeft - 1);
}

test('points at the assistant button, the 3D view and the place of the wind button', async ({
  page,
}) => {
  await blockExternalRequests(page);
  await signUp(page);
  await expect(page.getByRole('dialog', { name: 'Origen y destino' })).toBeVisible();

  const assistantButton = page.getByRole('button', { name: 'Te ayudo paso a paso' });
  const button3d = page.getByRole('button', { name: 'Ver en 3D el sol y las sombras' });
  await expect(assistantButton).toHaveAttribute('title', 'Te ayudo paso a paso');

  await goToStep(page, '¿Prefieres que te guíe?');
  await expect(page.getByRole('dialog', { name: '¿Prefieres que te guíe?' })).toContainText(
    'Toca este botón (el bocadillo)'
  );
  await expectHighlighted(page, assistantButton);

  await goToStep(page, 'Sol y sombras en 3D');
  await expectHighlighted(page, button3d);

  // Without a route of «Evitar el viento» there is no wind button: the step points at «3D».
  await goToStep(page, 'Tu ruta y el viento');
  await expect(page.getByRole('dialog', { name: 'Tu ruta y el viento' })).toContainText(
    'aparece este botón debajo de «3D»'
  );
  await expectHighlighted(page, button3d);
});

test('on a phone the column of buttons covers neither the header, the weather nor the panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await blockExternalRequests(page);
  await signUp(page);
  const tutorial = page.getByRole('dialog', { name: 'Origen y destino' });
  await tutorial.getByRole('button', { name: 'Saltar tutorial' }).click();
  await expect(tutorial).toBeHidden();

  const column = await page.locator('.map-side-buttons').boundingBox();
  expect(column).not.toBeNull();
  const selectors = ['.app-header', '[data-tour="current-weather"]', '.route-search-panel'];
  const boxes = await Promise.all(
    selectors.map((selector) => page.locator(selector).first().boundingBox())
  );
  boxes.forEach((box, index) => {
    if (box) expect(overlaps(column, box), selectors[index]).toBe(false);
  });
  await page.getByRole('button', { name: 'Te ayudo paso a paso' }).click();
  await expect(page.getByRole('dialog', { name: 'Te ayudo paso a paso' })).toBeVisible();
});
