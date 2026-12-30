import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import api from '../../apiClient.js';
import { sendAll, shrinkPhoto } from '../../utils/photoUpload';

const btn = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40';
const ACCEPT = {
  photo: 'image/jpeg,image/png,image/webp',
  template: 'image/jpeg,image/png,image/webp,image/svg+xml',
  original: 'image/jpeg,image/png,image/webp,image/svg+xml,image/tiff,application/pdf',
};

/**
 * Uploads files to Cloudinary through MIS and hands back
 * [{ url, publicId, name, format }]. Print originals come back without a url:
 * they are private and open only through a short-lived link.
 */
export default function DesignUpload({ purpose = 'photo', label, disabled, max = 12, multiple = true, onUploaded, onError }) {
  const input = useRef(null);
  const [progress, setProgress] = useState('');

  async function upload(files) {
    const list = [...files].slice(0, max);
    if (!list.length) return;
    const { done, error } = await sendAll(list, async (f) => {
      const body = new FormData();
      body.append('file', purpose === 'photo' ? await shrinkPhoto(f) : f);
      return (await api.post('/api/item-designs/uploads?purpose=' + purpose, body)).data.result;
    }, (n, of) => setProgress(`Uploading: ${n} of ${of} done`));
    setProgress('');
    if (input.current) input.current.value = '';
    if (error) onError?.(error?.response?.data?.message || 'A file could not be uploaded. Please try again.');
    if (done.length) onUploaded(done);
  }

  return (
    <>
      <input ref={input} type="file" accept={ACCEPT[purpose]} multiple={multiple} hidden onChange={e => upload(e.target.files)} />
      <button type="button" className={btn} disabled={disabled || !!progress || max <= 0} onClick={() => input.current?.click()}>{progress || label}</button>
    </>
  );
}

DesignUpload.propTypes = {
  purpose: PropTypes.oneOf(['photo', 'template', 'original']), label: PropTypes.string.isRequired, disabled: PropTypes.bool,
  max: PropTypes.number, multiple: PropTypes.bool, onUploaded: PropTypes.func.isRequired, onError: PropTypes.func,
};
