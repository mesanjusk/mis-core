import { describe, expect, test } from 'vitest';
import { addPhotos, buildPayload, detailsFromView, makeMainPhoto, normalisePhotos, removeAt } from './websiteDetailsModel';

const view = (over = {}) => ({
  itemUuid: 'u1', revision: 3, status: 'published', editableMaster: false, hasProfile: true, groupName: 'Visiting Cards',
  basic: { title: 'Visiting Card', sku: 'VC-1', description: 'Old text', category: 'g1', subcategory: '', unit: 'Nos', productType: 'physical', renderer: 'print', size: '', material: '', customizationDetails: '', badge: '', price: '', gstPercent: '', quantityPricing: [] },
  displayMedia: { items: [{ url: 'https://x/a.jpg', publicId: 'a', kind: 'thumbnail', alt: '' }], youtubeUrl: '', instagramUrl: '' },
  templateMedia: [],
  design: {}, production: {}, seo: { slug: 'visiting-card', seoTitle: 'Keep me' },
  ...over,
});

describe('website details (simple panel)', () => {
  test('reads the server view', () => {
    const d = detailsFromView(view());
    expect(d).toMatchObject({ status: 'published', description: 'Old text', badge: '' });
    expect(d.photos).toEqual([{ url: 'https://x/a.jpg', publicId: 'a', kind: 'thumbnail', alt: '' }]);
  });

  test('exactly one main photo, always first', () => {
    const p = addPhotos([], [{ url: 'https://x/1.jpg' }, { url: 'https://x/2.jpg' }]);
    expect(p.map(x => x.kind)).toEqual(['thumbnail', 'photo']);
    const m = makeMainPhoto(p, 1);
    expect(m.map(x => x.url)).toEqual(['https://x/2.jpg', 'https://x/1.jpg']);
    expect(m.map(x => x.kind)).toEqual(['thumbnail', 'photo']);
    expect(normalisePhotos(removeAt(m, 0))).toEqual([{ url: 'https://x/1.jpg', publicId: '', kind: 'thumbnail', alt: '' }]);
  });

  test('payload keeps everything the panel does not show', () => {
    const d = { ...detailsFromView(view()), description: ' New text ', badge: 'NEW', status: 'hidden' };
    const body = buildPayload(view(), d);
    expect(body.expectedRevision).toBe(3);
    expect(body.status).toBe('hidden');
    expect(body.basic).toMatchObject({ title: 'Visiting Card', sku: 'VC-1', description: 'New text', badge: 'NEW', category: 'g1' });
    expect(body.seo).toMatchObject({ slug: 'visiting-card', seoTitle: 'Keep me' });
    expect(body.displayMedia.items[0]).toMatchObject({ kind: 'thumbnail', alt: 'Visiting Card' });
    expect(body.basic.size).not.toBe(''); // standard value filled
  });
});
