/**
 * Characterization tests for EnhancedImageOptimizer's URL output (plan 161).
 * Written against the code before the image-URL builders were consolidated, to
 * show the consolidation changes no server-rendered URL: every expectation here
 * is the exact string the old implementation produced.
 */
import { describe, it, expect } from 'vitest';
import { EnhancedImageOptimizer } from '../enhanced-optimizer';

const SQUARE =
  'https://items-images-sandbox.s3.us-west-2.amazonaws.com/files/abc/original.jpeg';
const SQUARECDN =
  'https://items-images-production.squarecdn.com/files/def/x.jpg';
describe('generateResponsiveSrcSet', () => {
  it('Square product image, avif, square crop (the PDP hero)', () => {
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet(SQUARE, 'avif', {
        width: 800,
        height: 800,
        quality: 85,
      })
    ).toMatchInlineSnapshot(
      `"/.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=320&q=85&fit=cover&h=320&fm=avif 320w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=640&q=85&fit=cover&h=640&fm=avif 640w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=768&q=85&fit=cover&h=768&fm=avif 768w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=1024&q=85&fit=cover&h=1024&fm=avif 1024w"`
    );
  });

  it('Square product image, webp and jpeg', () => {
    const o = { width: 800, height: 800, quality: 85 };
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet(SQUARE, 'webp', o)
    ).toMatchInlineSnapshot(
      `"/.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=320&q=85&fit=cover&h=320&fm=webp 320w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=640&q=85&fit=cover&h=640&fm=webp 640w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=768&q=85&fit=cover&h=768&fm=webp 768w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=1024&q=85&fit=cover&h=1024&fm=webp 1024w"`
    );
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet(SQUARE, 'jpeg', o)
    ).toMatchInlineSnapshot(
      `"/.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=320&q=85&fit=cover&h=320 320w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=640&q=85&fit=cover&h=640 640w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=768&q=85&fit=cover&h=768 768w, /.netlify/images?url=https%3A%2F%2Fitems-images-sandbox.s3.us-west-2.amazonaws.com%2Ffiles%2Fabc%2Foriginal.jpeg&w=1024&q=85&fit=cover&h=1024 1024w"`
    );
  });

  it('squarecdn.com host is treated as a Square image', () => {
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet(SQUARECDN, 'avif', {
        width: 400,
        height: 400,
      })
    ).toMatchInlineSnapshot(
      `"/.netlify/images?url=https%3A%2F%2Fitems-images-production.squarecdn.com%2Ffiles%2Fdef%2Fx.jpg&w=320&q=48&fit=cover&h=320&fm=avif 320w"`
    );
  });

  it('passes unsupported hosts and invalid URLs through unchanged', () => {
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet(
        'https://example.com/a.jpg',
        'avif',
        { width: 320 }
      )
    ).toMatchInlineSnapshot(`"https://example.com/a.jpg 320w"`);
    expect(
      EnhancedImageOptimizer.generateResponsiveSrcSet('not a url', 'avif', {
        width: 320,
      })
    ).toMatchInlineSnapshot(`"not a url 320w"`);
  });
});

describe('generateOptimizedSources', () => {
  it("resizes Square's regional S3 photo, leaving the format to Netlify", () => {
    const set = EnhancedImageOptimizer.generateOptimizedSources(SQUARE, {
      width: 600,
      height: 600,
      quality: 85,
    });
    expect(set.jpeg).toBe(
      `/.netlify/images?url=${encodeURIComponent(SQUARE)}&w=600&q=85&fit=cover&h=600`
    );
    // Forced AVIF came out larger than what Netlify picks by itself.
    expect(set.avif).toBeUndefined();
    expect(set.webp).toBeUndefined();
  });
});

describe('uploaded images (/media/)', () => {
  const UPLOAD = '/media/0123456789abcdef0123456789abcdef';
  // What a Square image gets, with the upload in place of its address.
  const asUpload = (url: string) =>
    url.replaceAll(encodeURIComponent(SQUARE), encodeURIComponent(UPLOAD));
  const options = { width: 800, height: 533, quality: 85 };

  it.each(['avif', 'webp', 'jpeg'] as const)(
    'builds a %s srcset as for a Square image',
    (format) => {
      expect(
        EnhancedImageOptimizer.generateResponsiveSrcSet(UPLOAD, format, options)
      ).toBe(
        asUpload(
          EnhancedImageOptimizer.generateResponsiveSrcSet(
            SQUARE,
            format,
            options
          )
        )
      );
    }
  );

  it('offers the same sources as for a Square image', () => {
    const upload = EnhancedImageOptimizer.generateOptimizedSources(
      UPLOAD,
      options
    );
    const square = EnhancedImageOptimizer.generateOptimizedSources(
      SQUARECDN,
      options
    );

    const fromCdn = (url: string) =>
      url.replaceAll(encodeURIComponent(SQUARECDN), encodeURIComponent(UPLOAD));

    expect(upload.avif).toBe(fromCdn(square.avif!));
    expect(upload.webp).toBe(fromCdn(square.webp!));
    expect(upload.jpeg).toBe(fromCdn(square.jpeg));
    expect(upload.jpeg).toContain('/.netlify/images?url=%2Fmedia%2F');
  });
});
