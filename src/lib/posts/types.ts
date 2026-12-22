/**
 * Post content as the admin editor saves it and the public pages render it.
 * The shapes follow the editor's JSON; `parsePostContent` is the only way
 * untrusted input should become one of these.
 */
export type Section = 'shop-news' | 'classic-vid';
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
  | { type: 'blockquote'; content: Block[] }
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
  | { type: 'products'; attrs: { items: { id: string; name: string }[] } }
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
  section: Section;
  event: boolean;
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
