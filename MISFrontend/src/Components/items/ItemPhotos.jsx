import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Box, Button, FormControlLabel, IconButton, LinearProgress, Stack, Switch, Tooltip, Typography } from '@mui/material';
import AddPhotoAlternateRoundedIcon from '@mui/icons-material/AddPhotoAlternateRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded';
import { errorText, uploadWebsiteImage } from '../websiteDetails/websiteDetailsApi';
import { MAX_PHOTOS, addPhotos, makeMainPhoto, normalisePhotos, removeAt } from '../websiteDetails/websiteDetailsModel';
import { sendAll } from '../../utils/photoUpload';

const small = (url) => (url && url.includes('/image/upload/') ? url.replace('/image/upload/', '/image/upload/c_fill,w_220,h_220,f_auto,q_auto/') : url);

/**
 * The website part of an item: show it or not, and its photos. Photos upload as
 * soon as they are chosen; the item window's Save button keeps them on the item.
 * value: { status, photos }
 */
export default function ItemPhotos({ value, onChange, onBusy, disabled }) {
  const input = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const { photos } = value;
  const room = MAX_PHOTOS - photos.length;
  const blocked = disabled || Boolean(progress);

  async function add(files) {
    const chosen = [...files];
    if (input.current) input.current.value = '';
    if (!chosen.length || blocked) return;
    const images = chosen.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    const list = images.slice(0, room);
    const problems = [];
    if (images.length < chosen.length) problems.push('Some files were left out. Use JPEG, PNG or WebP photos.');
    if (images.length > room) problems.push(`An item can have ${MAX_PHOTOS} photos.`);
    setError(problems.join(' '));
    if (!list.length) return;
    onBusy?.(true);
    const { done, error: failed } = await sendAll(list, (f) => uploadWebsiteImage(f, 'display'), (n, of) => setProgress({ n, of }));
    setProgress(null);
    if (done.length) onChange((v) => ({ ...v, photos: addPhotos(v.photos, done) }));
    if (failed) setError(`${done.length ? `${done.length} of ${list.length} photos were added. ` : ''}${errorText(failed, 'A photo could not be uploaded. Please choose it again.')}`);
    onBusy?.(false);
  }

  return (
    <Stack spacing={1.5}>
      <FormControlLabel sx={{ m: 0, gap: 1 }}
        control={<Switch checked={value.status === 'published'} disabled={disabled} onChange={(e) => { const show = e.target.checked; onChange((v) => ({ ...v, status: show ? 'published' : 'hidden' })); }} />}
        label="Show on sanjusk.in" />
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Item photos" onChange={(e) => add(e.target.files)} />
      <Box onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        sx={{ border: '1.5px dashed', borderColor: over ? 'primary.main' : 'divider', bgcolor: over ? 'action.hover' : 'grey.50', borderRadius: 2, p: 1.5 }}>
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1.25} alignItems="center">
          {photos.map((p, i) => (
            <Box key={p.url} sx={{ position: 'relative', width: 104, height: 104, borderRadius: 2, overflow: 'hidden', border: '1px solid', borderColor: i ? 'divider' : 'primary.main', bgcolor: 'common.white' }}>
              <Box component="img" src={small(p.url)} alt={i ? `Photo ${i + 1}` : 'Main photo'} sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <Tooltip title={i ? 'Make this the main photo' : 'Main photo'}>
                <IconButton size="small" disabled={disabled} aria-label={i ? `Make photo ${i + 1} the main photo` : 'This is the main photo'} onClick={() => onChange((v) => ({ ...v, photos: makeMainPhoto(v.photos, i) }))}
                  sx={{ position: 'absolute', left: 3, top: 3, p: 0.4, bgcolor: 'rgba(255,255,255,.92)', '&:hover': { bgcolor: 'common.white' } }}>
                  {i ? <StarBorderRoundedIcon fontSize="small" /> : <StarRoundedIcon fontSize="small" color="primary" />}
                </IconButton>
              </Tooltip>
              <IconButton size="small" disabled={disabled} aria-label={`Remove photo ${i + 1}`} onClick={() => onChange((v) => ({ ...v, photos: normalisePhotos(removeAt(v.photos, i)) }))}
                sx={{ position: 'absolute', right: 3, top: 3, p: 0.4, bgcolor: 'rgba(255,255,255,.92)', '&:hover': { bgcolor: 'common.white' } }}>
                <CloseRoundedIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
          {room > 0 && (
            <Button type="button" variant={photos.length ? 'outlined' : 'contained'} startIcon={<AddPhotoAlternateRoundedIcon />} disabled={blocked} onClick={() => input.current?.click()}>
              {photos.length ? 'Add more' : 'Add photos'}
            </Button>
          )}
          {!photos.length && <Typography variant="body2" color="text.secondary">Choose them all together, or drop them here.</Typography>}
        </Stack>
        {progress && (
          <Box role="status" sx={{ mt: 1.25 }}>
            <LinearProgress variant="determinate" value={Math.max(6, (progress.n / progress.of) * 100)} />
            <Typography variant="caption" color="text.secondary">Uploading photos: {progress.n} of {progress.of} done</Typography>
          </Box>
        )}
      </Box>
      {photos.length > 1 && <Typography variant="caption" color="text.secondary">Customers see the starred photo first. Tap a star to change it.</Typography>}
      {error && <Alert severity="warning">{error}</Alert>}
    </Stack>
  );
}

ItemPhotos.propTypes = {
  value: PropTypes.shape({ status: PropTypes.string, photos: PropTypes.array }).isRequired,
  onChange: PropTypes.func.isRequired, onBusy: PropTypes.func, disabled: PropTypes.bool,
};
