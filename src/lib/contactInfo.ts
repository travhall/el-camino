// src/lib/contactInfo.ts
// Netlify Blobs-backed contact info with siteConfig fallback.

import { getStore } from '@netlify/blobs';
import { siteConfig } from '@/lib/site-config';
import { toTelNumber } from '@/lib/phone';

export interface ContactInfo {
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  phone: string; // display format, e.g. "(715) 912-1169"
  phoneRaw: string; // tel: format, e.g. "+17159121169"
  email: string;
}

const STORE = 'shop-config';
const KEY = 'contact-info';

function seed(): ContactInfo {
  const { contact, name } = siteConfig;
  return {
    name,
    street: contact.address.street,
    city: contact.address.city,
    state: contact.address.state,
    zip: contact.address.zip,
    phone: contact.phone.display,
    phoneRaw: contact.phone.number,
    email: contact.email,
  };
}

export async function getContactInfo(): Promise<ContactInfo> {
  try {
    const store = getStore(STORE);
    const data = await store.get(KEY, { type: 'json' });
    if (data) {
      const info = data as ContactInfo;
      // Saves made before the +1 fix stored "+7159121169". Rebuild the dialable
      // form from the display number so they heal without a re-save.
      return info.phone ? { ...info, phoneRaw: toTelNumber(info.phone) } : info;
    }
  } catch {
    // Blobs unavailable (local dev without env vars)
  }
  return seed();
}

export async function saveContactInfo(info: ContactInfo): Promise<void> {
  const store = getStore(STORE);
  await store.setJSON(KEY, info);
}
