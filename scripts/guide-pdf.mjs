/**
 * Prints the user guide (/admin/guide) to the PDF the page links to. Run it
 * after changing a chapter or a picture, with the site running:
 *
 *   GUIDE_PASSWORD=<an admin password> node scripts/guide-pdf.mjs [http://localhost:4321]
 */
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:4321';
const password = process.env.GUIDE_PASSWORD;
if (!password) {
  console.error('Set GUIDE_PASSWORD to an admin password for that site.');
  process.exit(1);
}
const out = fileURLToPath(
  new URL('../src/assets/guide/el-camino-admin-guide.pdf', import.meta.url)
);

const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    baseURL: base,
    colorScheme: 'light',
    viewport: { width: 1100, height: 1000 },
  });
  const signedIn = await context.request.post('/api/admin-auth', {
    form: { password, from: '/admin' },
    headers: { Origin: base },
    maxRedirects: 0,
  });
  if (signedIn.headers().location !== '/admin')
    throw new Error(`Could not sign in (${signedIn.status()})`);

  const page = await context.newPage();
  // The dev server may reload the page once after an edit: let it settle.
  const response = await page.goto('/admin/guide', {
    waitUntil: 'networkidle',
  });
  if (!response?.ok())
    throw new Error(`The guide answered ${response?.status()}`);

  // A PDF keeps a JPEG as it is but unpacks WebP to several times the size.
  await page.evaluate(async () => {
    for (const img of document.querySelectorAll('.guide-text img')) {
      img.loading = 'eager';
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      img.src = canvas.toDataURL('image/jpeg', 0.8);
      await img.decode();
    }
    document.title = 'El Camino admin: user guide';
    await document.fonts.ready;
  });

  await page.pdf({
    path: out,
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true,
    outline: true,
  });
  console.log(`${out} (${Math.round(statSync(out).size / 1024)} KB)`);
} finally {
  await browser.close();
}
