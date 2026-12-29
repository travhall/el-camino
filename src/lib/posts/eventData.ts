/** What search engines are told about an event (schema.org `Event`). */
import { mediaPath } from '@/lib/posts/mediaPath';
import type { EventAttrs } from '@/lib/posts/types';
import { siteConfig } from '@/lib/site-config';

export function eventData({
  name,
  date,
  start,
  end,
  location,
  description,
  photo,
}: EventAttrs) {
  // The shop's address is known; another place is only its name.
  const { street, city, state, zip } = siteConfig.contact.address;
  const place = location && {
    '@type': 'Place',
    name: location,
    ...(location === siteConfig.name && {
      address: {
        '@type': 'PostalAddress',
        streetAddress: street,
        addressLocality: city,
        addressRegion: state,
        postalCode: zip,
        addressCountry: 'US',
      },
    }),
  };
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name,
    // Without an offset, a time is read as the time where the event is.
    startDate: start ? `${date}T${start}` : date,
    // An end that reads as earlier is past midnight, on a day not asked for.
    ...(end > start && { endDate: `${date}T${end}` }),
    ...(description && { description }),
    ...(photo && { image: `${siteConfig.url}${mediaPath(photo.mediaId)}` }),
    ...(place && { location: place }),
  };
}
