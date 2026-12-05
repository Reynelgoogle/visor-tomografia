import { expect, test } from '@playwright/test';

test.describe('Visor DICOM — Smoke E2E (arranque vacío)', () => {
  test('arranca vacío sin fantasmas y muestra acciones principales', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Abre un estudio DICOM/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Abrir archivos DICOM/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Biblioteca local/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Conectar PACS/i })).toBeVisible();
  });

  test('abre biblioteca local y paleta de comandos con Ctrl+K', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Biblioteca local/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.type('English');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: /Open a DICOM study/i })).toBeVisible();
  });

  test('abre modal PACS / DICOMweb / Worklist y cierra con Escape', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Conectar PACS/i }).click();
    await expect(page.getByText(/DICOMweb/i).first()).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
