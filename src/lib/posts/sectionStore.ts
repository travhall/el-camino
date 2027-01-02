/** Where the shop's own list of sections is kept: one record for the site. */
import { getStore } from '@netlify/blobs';
import { DEFAULT_SECTIONS, type Sections } from './sections';

const KEY = 'post-sections';
const settings = () =>
  getStore({ name: 'site-content-settings', consistency: 'strong' });

/** Rejects if it cannot be read: a change must not start from the defaults. */
export const readSections = async (): Promise<Sections> =>
  (await settings().get(KEY, { type: 'json' })) ?? DEFAULT_SECTIONS;

/** To show names only. Without the list there are still the posts. */
export const getSections = (read = readSections()): Promise<Sections> =>
  read.catch((error) => {
    console.error('[posts] Could not read the sections:', error);
    return DEFAULT_SECTIONS;
  });

export async function saveSections(sections: Sections): Promise<void> {
  await settings().setJSON(KEY, sections);
}
