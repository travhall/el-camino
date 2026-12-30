import type { APIRoute } from 'astro';
import { squareClient } from '@/lib/square/client';
import { extractSaleInfo } from '@/lib/square/catalogUtils';
import type { SaleInfo } from '@/lib/square/types';
import type { CatalogObject } from 'square-legacy';

const MAX_VARIATION_IDS = 50;

export const POST: APIRoute = async ({ request }) => {
  try {
    const { variationIds } = await request.json();

    if (!Array.isArray(variationIds) || variationIds.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid variation IDs array',
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    if (variationIds.length > MAX_VARIATION_IDS) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many variation IDs' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const batchResult = await squareClient.catalog.batchGet({
      objectIds: variationIds,
      includeRelatedObjects: false,
    });

    const saleInfo: Record<string, SaleInfo | null> = {};
    // Current regular price in dollars. The cart holds the price from when a
    // line was added, and checkout charges this one.
    const prices: Record<string, number> = {};

    for (const variationId of variationIds) {
      const catalogObject = batchResult.objects?.find(
        (obj: CatalogObject) => obj.id === variationId
      );

      if (!catalogObject || catalogObject.type !== 'ITEM_VARIATION') {
        saleInfo[variationId] = null;
        continue;
      }

      const priceMoney = catalogObject.itemVariationData?.priceMoney;
      const regularPrice = priceMoney ? Number(priceMoney.amount) / 100 : 0;
      if (priceMoney?.amount != null) prices[variationId] = regularPrice;

      const extractedSaleInfo = extractSaleInfo(
        catalogObject.customAttributeValues,
        regularPrice
      );

      saleInfo[variationId] = extractedSaleInfo;
    }

    return new Response(
      JSON.stringify({
        success: true,
        saleInfo,
        prices,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control':
            'public, max-age=120, s-maxage=300, stale-while-revalidate=1800',
          'Netlify-CDN-Cache-Control':
            'public, s-maxage=300, stale-while-revalidate=1800',
          'Netlify-Cache-Tag': 'sale-info,products',
        },
      }
    );
  } catch (error) {
    console.error('Error fetching sale info:', error);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Failed to fetch sale info',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
};
