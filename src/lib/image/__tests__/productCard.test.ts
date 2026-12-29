import { describe, expect, it } from 'vitest';
import {
  PRODUCT_CARD_IMAGE_SIZES,
  productCardPreload,
  productCardSources,
} from '../productCard';

const PHOTO =
  'https://items-images-production.s3.us-west-2.amazonaws.com/files/abc/original.jpeg';
const params = (entry: string) =>
  new URL(entry.split(' ')[0], 'https://example.com').searchParams;
const values = (srcset: string, key: string) =>
  srcset.split(', ').map((e) => params(e).get(key));

describe('productCardSources', () => {
  const sources = productCardSources(PHOTO);

  it('offers square photos up to 1024 wide', () => {
    expect(values(sources.jpeg, 'w')).toEqual(['320', '640', '768', '1024']);
    expect(values(sources.jpeg, 'h')).toEqual(['320', '640', '768', '1024']);
  });

  it('compresses the sizes dense screens pick harder', () => {
    expect(values(sources.jpeg, 'q')).toEqual(['70', '50', '50', '50']);
  });
});

describe('productCardPreload', () => {
  it("asks for the card's own set, so the photo downloads once", () => {
    expect(productCardPreload(PHOTO)).toEqual({
      imagesrcset: productCardSources(PHOTO).jpeg,
      imagesizes: PRODUCT_CARD_IMAGE_SIZES,
      type: undefined,
    });
  });
});
