/**
 * Render tests for the size guide: a button in the size row and the table it
 * opens under the sizes.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import SizeGuide from '@/components/SizeGuide.astro';
import SizeGuideTable from '@/components/SizeGuideTable.astro';

async function render(
  component: typeof SizeGuide,
  props: Record<string, unknown> = {}
) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(component, { props });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

const cells = (page: Awaited<ReturnType<typeof render>>, selector: string) =>
  Array.from(page.querySelectorAll(selector)).map((el) =>
    el.textContent!.trim()
  );

describe('SizeGuide', () => {
  it('is a closed disclosure button for the table', async () => {
    const button = (await render(SizeGuide)).querySelector('button')!;

    expect(button.textContent!.trim()).toBe('Size Guide');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBe('size-guide-panel');
  });

  it('shows the bottoms table, hidden until asked for', async () => {
    const page = await render(SizeGuideTable, { category: 'bottoms' });

    expect(
      page.getElementById('size-guide-panel')!.hasAttribute('hidden')
    ).toBe(true);
    expect(cells(page, 'thead th')).toEqual([
      'Waist',
      'Waist (actual)',
      'Hip',
      'Inseam',
    ]);
    expect(cells(page, 'tbody tr:first-child > *')).toEqual([
      '28',
      '28"',
      '28"',
      '30"',
    ]);
    expect(cells(page, 'tbody tr')).toHaveLength(6);
    expect(page.body.textContent).toContain(
      'Measurements are approximate. When between sizes, we recommend sizing up.'
    );
  });

  it('shows the tops table by default', async () => {
    const page = await render(SizeGuideTable);

    expect(cells(page, 'thead th')).toEqual(['Size', 'Chest', 'Waist', 'Hips']);
    expect(cells(page, 'tbody tr:last-child > *')).toEqual([
      '2XL',
      '46–48"',
      '38–40"',
      '48–50"',
    ]);
    expect(page.body.textContent).toContain('Tops & Outerwear');
  });
});
