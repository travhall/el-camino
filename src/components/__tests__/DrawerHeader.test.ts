/**
 * Quick view and the cart drawer are a pair: the same header and frame.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import QuickView from '@/components/QuickView.astro';
import MiniCart from '@/components/MiniCart.astro';

type Component = Parameters<AstroContainer['renderToString']>[0];

async function render(component: Component) {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(component);
  return window.document;
}

describe('the two drawers', () => {
  it('draw their title and close button the same way', async () => {
    const quick = await render(QuickView);
    const cart = await render(MiniCart);

    const title = cart.querySelector('#mini-cart-title')!;
    const close = cart.querySelector('#close-mini-cart')!;
    expect(title.className).toBe(
      quick.querySelector('#quick-view-title')!.className
    );
    expect(close.className).toBe(
      quick.querySelector('#close-quick-view')!.className
    );
    expect(title.className).toContain('h-11');
    expect(close.className).toContain('size-11');
    expect(close.getAttribute('aria-label')).toBe('Close cart');
  });

  it('keep the cart count in the title', async () => {
    const cart = await render(MiniCart);
    const title = cart.querySelector('#mini-cart-title')!;

    expect(title.textContent!.replace(/\s+/g, ' ').trim()).toBe('Cart (0)');
    expect(title.querySelector('#mini-cart-count')).not.toBeNull();
  });

  it('share a frame, and fit the window a tablet really shows', async () => {
    const quick = await render(QuickView);
    const cart = await render(MiniCart);

    for (const panel of [
      quick.querySelector('#quick-view-panel')!,
      cart.querySelector('#mini-cart-panel')!,
    ]) {
      expect(panel.className).toContain('h-dvh');
      expect(panel.className).toContain('border-4 border-(--surface-primary)');
    }
  });
});
