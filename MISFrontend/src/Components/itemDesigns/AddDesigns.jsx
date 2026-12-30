import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import AddPhotoAlternateRoundedIcon from '@mui/icons-material/AddPhotoAlternateRounded';
import api from '../../apiClient.js';
import { sendAll, shrinkPhoto } from '../../utils/photoUpload';
import { LIMITS, nextNames } from './designModel';

const MAX_FILES = 100;
const message = (e) => e?.response?.data?.message || 'Check your connection and try again.';
const designs = (n) => `${n} design${n === 1 ? '' : 's'}`;

/**
 * Choose photos and that is all: each photo becomes a design of its own, named
 * "Design 2", "Design 3"… and shown on sanjusk.in. Open a design to rename it.
 *
 * Once an item has designs, sanjusk.in shows those in place of the item's own
 * photos. So the first time, those photos are kept as the first design.
 */
export default function AddDesigns({ itemUuid, cardRef = '', cardPhotos, existing, onBusy, onAdded }) {
  const input = useRef(null);
  const [progress, setProgress] = useState(null);
  const [left, setLeft] = useState([]); // photos that could not be added yet
  const [error, setError] = useState('');

  useEffect(() => {
    if (!progress) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);

  async function ownPhotos() {
    if (existing.some((d) => d.status === 'published')) return [];
    const photos = cardRef ? cardPhotos || []
      : (await api.get('/api/website-items/' + encodeURIComponent(itemUuid), { cache: false })).data.result?.displayMedia?.items || [];
    return existing.some((d) => d.thumbnail && d.thumbnail === photos[0]?.url) ? [] : photos.slice(0, LIMITS.photos);
  }

  async function add(entries) {
    setError('');
    onBusy?.(true);
    setProgress({ text: 'Starting…', part: 0 });
    let saved = 0;
    let waiting = entries;
    try {
      const own = await ownPhotos();
      const upload = async (entry) => {
        if (entry.saved) return;
        const body = new FormData();
        body.append('file', await shrinkPhoto(entry.file));
        const { data } = await api.post('/api/item-designs/uploads?purpose=photo', body);
        // Kept, so trying again does not upload it twice.
        entry.saved = { url: data.result.url, publicId: data.result.publicId };
      };
      const { error: failed } = await sendAll(entries, upload, (n, of) => setProgress({ text: `Uploading photos: ${n} of ${of} done`, part: (n / of) * 80 }));
      const ready = entries.filter((e) => e.saved);
      const all = [...(own.length && ready.length ? [{ own: true, photos: own }] : []), ...ready.map((e) => ({ entry: e, photos: [e.saved] }))];
      const names = nextNames(existing.map((d) => d.name), all.length);
      const start = Math.max(-1, ...existing.map((d) => Number(d.sortOrder) || 0)) + 1;
      for (const [i, d] of all.entries()) {
        setProgress({ text: `Saving design ${i + 1} of ${all.length}`, part: 80 + (i / all.length) * 20 });
        await api.post('/api/item-designs', {
          itemUuid, ...(cardRef ? { cardRef } : {}), name: names[i], status: 'published', sortOrder: start + i,
          photos: d.photos.map((p, n) => ({ url: p.url, publicId: p.publicId || '', alt: p.alt || '', kind: n ? 'mockup' : 'original' })),
        });
        if (!d.own) { saved += 1; waiting = waiting.filter((e) => e !== d.entry); }
      }
      if (failed) throw failed;
      toast.success(`${designs(saved)} added`);
    } catch (e) {
      setError(`${saved ? `${designs(saved)} added. ` : ''}${waiting.length} photo${waiting.length === 1 ? ' was' : 's were'} not added: ${message(e)}`);
    } finally {
      setLeft(waiting);
      setProgress(null);
      onBusy?.(false);
      await onAdded();
    }
  }

  function choose(files) {
    const chosen = [...files];
    if (input.current) input.current.value = '';
    const images = chosen.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (images.length < chosen.length) toast.error('Some files were left out. Use JPEG, PNG or WebP photos.');
    if (images.length > MAX_FILES) toast.error(`Only the first ${MAX_FILES} photos are added. Add the rest after this.`);
    if (images.length) add([...left, ...images.slice(0, MAX_FILES).map((file) => ({ file }))]);
  }

  return (
    <Box sx={{ mb: 2 }}>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Photos of new designs" onChange={(e) => choose(e.target.files)} />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.25 }}>
        <Button type="button" variant="contained" startIcon={<AddPhotoAlternateRoundedIcon />} disabled={Boolean(progress)} onClick={() => input.current?.click()}>Add designs</Button>
        <Typography variant="body2" color="text.secondary">Just choose the photos. Each photo becomes one design.</Typography>
      </Box>
      {progress && <Box role="status" sx={{ mt: 1.25 }}><LinearProgress variant="determinate" value={Math.max(5, progress.part)} /><Typography variant="caption" color="text.secondary">{progress.text}</Typography></Box>}
      {error && <Alert severity="error" sx={{ mt: 1.25 }} action={left.length > 0 && <Button color="inherit" size="small" onClick={() => add(left)}>Try again</Button>}>{error}</Alert>}
    </Box>
  );
}

AddDesigns.propTypes = {
  itemUuid: PropTypes.string.isRequired, cardRef: PropTypes.string, cardPhotos: PropTypes.arrayOf(PropTypes.shape({ url: PropTypes.string })),
  existing: PropTypes.arrayOf(PropTypes.shape({ name: PropTypes.string, status: PropTypes.string, thumbnail: PropTypes.string, sortOrder: PropTypes.number })).isRequired,
  onBusy: PropTypes.func, onAdded: PropTypes.func.isRequired,
};
