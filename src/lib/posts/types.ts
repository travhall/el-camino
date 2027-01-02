/**
 * Post content as the admin editor saves it and the public pages render it.
 * The shapes follow the editor's JSON; `parsePostContent` is the only way
 * untrusted input should become one of these.
 */
/** What a post can be filed under, in the order the editor lists them. */
/** The ways a Products block can be laid out, besides the grid. */
export const PRODUCT_STYLES = ['swipe', 'list'] as const;
export type ProductStyle = (typeof PRODUCT_STYLES)[number];

/**
 * The sections WordPress had, which the importer files by. The shop's own list
 * starts as these: see `sections.ts`.
 */
export const SECTIONS = [
  { slug: 'shop-news', name: 'Shop News' },
  { slug: 'classic-vid', name: 'Classic Vid' },
  { slug: 'community', name: 'Community' },
  { slug: 'contest', name: 'Contest' },
  { slug: 'demo', name: 'Demo' },
  { slug: 'el-camino', name: 'El Camino' },
  { slug: 'industry-news', name: 'Industry News' },
  { slug: 'new-product', name: 'New Product' },
  { slug: 'skate-camp', name: 'Skate Camp' },
  { slug: 'skate-history', name: 'Skate History' },
  { slug: 'skate-jam', name: 'Skate Jam' },
  { slug: 'skate-lessons', name: 'Skate Lessons' },
] as const;
export type EmbedProvider = 'youtube' | 'vimeo' | 'instagram' | 'tiktok';

export type Mark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'link'; attrs: { href: string } };

export type Inline =
  { type: 'text'; text: string; marks?: Mark[] } | { type: 'hardBreak' };

export type ListItem = { type: 'listItem'; content: Block[] };

export type Block =
  | { type: 'paragraph'; content?: Inline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: Inline[] }
  | { type: 'bulletList' | 'orderedList'; content: ListItem[] }
  | { type: 'blockquote'; attrs?: { cite: string }; content: Block[] }
  | { type: 'horizontalRule' }
  | {
      type: 'photo';
      attrs: {
        mediaId: string;
        width: number;
        height: number;
        alt: string;
        caption: string;
      };
    }
  | {
      type: 'embed';
      attrs: { provider: EmbedProvider; id: string; hash?: string };
    }
  | {
      type: 'video';
      attrs: { publicId: string; width: number; height: number };
    }
  | {
      type: 'products';
      attrs: {
        items: { id: string; name: string }[];
        /** Not set: a grid. */
        style?: ProductStyle;
      };
    }
  | {
      type: 'event';
      attrs: {
        name: string;
        /** YYYY-MM-DD */
        date: string;
        /** HH:MM, or '' when not said. */
        start: string;
        /** HH:MM, or ''. Only ever set with a start. */
        end: string;
        location: string;
        description: string;
        /** The sign-up link, or ''. */
        url: string;
        registrationRequired: boolean;
        photo: Cover | null;
      };
    };

export type EventAttrs = Extract<Block, { type: 'event' }>['attrs'];

export interface PostDoc {
  type: 'doc';
  content: Block[];
}

export interface Tag {
  name: string;
  slug: string;
}

export interface Cover {
  mediaId: string;
  width: number;
  height: number;
}

export interface PostContent {
  title: string;
  doc: PostDoc;
  /** A slug. Read it through `sectionOf`: that section may have been removed. */
  section: string;
  event: boolean;
  /** How the big card was chosen before `bigCard.ts`; read until one is picked. */
  featured: boolean;
  tags: Tag[];
  summary: string;
  cover: Cover | null;
}

export interface PostRecord {
  id: string;
  kind: 'post' | 'page';
  slug: string | null;
  draft: PostContent;
  published: PostContent | null;
  author: string;
  publishedAt: string | null;
  /**
   * When it was last published: the public modified date, which saving a draft
   * must not move. Absent until a publish writes it.
   */
  modifiedAt?: string;
  /**
   * The etag the last publish was made over. A phone that lost that answer
   * still holds it, and may save what was typed since (see post-save).
   */
  publishedFrom?: string;
  updatedAt: string;
  trashedAt: string | null;
}
