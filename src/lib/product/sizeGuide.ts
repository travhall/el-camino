/** The apparel size charts, in inches. */
export type SizeGuideCategory = 'tops' | 'bottoms';

export const SIZE_GUIDES: Record<
  SizeGuideCategory,
  { title: string; headers: string[]; rows: string[][] }
> = {
  tops: {
    title: 'Tops & Outerwear',
    headers: ['Size', 'Chest', 'Waist', 'Hips'],
    rows: [
      ['XS', '31–33"', '23–25"', '33–35"'],
      ['S', '34–36"', '26–28"', '36–38"'],
      ['M', '37–39"', '29–31"', '39–41"'],
      ['L', '40–42"', '32–34"', '42–44"'],
      ['XL', '43–45"', '35–37"', '45–47"'],
      ['2XL', '46–48"', '38–40"', '48–50"'],
    ],
  },
  bottoms: {
    title: 'Bottoms & Pants',
    headers: ['Waist', 'Waist (actual)', 'Hip', 'Inseam'],
    rows: [
      ['28', '28"', '28"', '30"'],
      ['30', '30"', '30"', '31"'],
      ['32', '32"', '32"', '32"'],
      ['34', '34"', '34"', '33"'],
      ['36', '36"', '36"', '34"'],
      ['38', '38"', '38"', '35"'],
    ],
  },
};
