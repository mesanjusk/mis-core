// The website part of an item in the item window: its photos and "show on
// sanjusk.in". Saved through PUT /api/website-items/:uuid, so there is still
// only ONE item master: the MIS Items record. Pure helpers, unit-tested.

import { fromView, toPayload, withStandardValues } from './itemFormModel';

export const MAX_PHOTOS = 12;

/** Server view (GET /api/website-items/:uuid) -> simple details. */
export function detailsFromView(view) {
  const f = fromView(view);
  return {
    status: f.status,
    description: f.basic.description || '',
    photos: f.displayMedia.items.map(i => ({ url: i.url, publicId: i.publicId || '', kind: i.kind || 'photo', alt: i.alt || '' })),
    templates: f.templateMedia.map(t => ({ url: t.url, publicId: t.publicId || '', name: t.name || '', role: t.role || 'blank', page: t.page || 1 })),
    badge: f.basic.badge || '',
    size: f.basic.size || '',
    material: f.basic.material || '',
  };
}

/** Put the main photo first and make sure exactly one photo is the main (thumbnail) one. */
export function normalisePhotos(photos) {
  const list = photos.slice(0, MAX_PHOTOS).map(p => ({ ...p }));
  if (!list.length) return list;
  let main = list.findIndex(p => p.kind === 'thumbnail');
  if (main < 0) main = 0;
  const [first] = list.splice(main, 1);
  return [{ ...first, kind: 'thumbnail' }, ...list.map(p => (p.kind === 'thumbnail' ? { ...p, kind: 'photo' } : p))];
}

export function addPhotos(photos, uploaded) {
  return normalisePhotos([...photos, ...uploaded.map(a => ({ url: a.url, publicId: a.publicId || '', kind: 'photo', alt: '' }))]);
}

export function makeMainPhoto(photos, index) {
  return normalisePhotos(photos.map((p, i) => ({ ...p, kind: i === index ? 'thumbnail' : (p.kind === 'thumbnail' ? 'photo' : p.kind) })));
}

export function removeAt(list, index) {
  return list.filter((_, i) => i !== index);
}

/**
 * Merge simple details into the full server view and build the PUT body.
 * Everything the item window does not show (SEO, print size, pricing…) is
 * kept as it is; blank fields get the same standard values as the Website
 * Items page.
 */
export function buildPayload(view, details) {
  const loaded = fromView(view);
  const merged = {
    ...loaded,
    basic: { ...loaded.basic, description: details.description.trim(), badge: details.badge, size: details.size.trim(), material: details.material.trim() },
    displayMedia: { ...loaded.displayMedia, items: normalisePhotos(details.photos) },
    templateMedia: details.templates.map(t => ({ ...t })),
  };
  const { form } = withStandardValues(merged, { categoryName: loaded.groupName });
  return toPayload(form, details.status);
}
