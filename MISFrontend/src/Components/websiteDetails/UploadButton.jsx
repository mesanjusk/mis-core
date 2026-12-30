import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { sendAll } from '../../utils/photoUpload';
import { uploadWebsiteImage } from './websiteDetailsApi';

const btn = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40';

/**
 * Uploads one or more images to Cloudinary through MIS and hands back
 * [{ url, publicId, name, format }]. Replaces the website's media library
 * picker: files go straight to the same Cloudinary account MIS already uses.
 */
export default function UploadButton({ purpose = 'display', label, disabled, max = 12, onUploaded, onError }) {
  const input = useRef(null);
  const [progress, setProgress] = useState('');
  const accept = purpose === 'template' ? 'image/jpeg,image/png,image/webp,image/svg+xml' : 'image/jpeg,image/png,image/webp';

  async function upload(files) {
    const list = [...files].slice(0, max);
    if (!list.length) return;
    const { done, error } = await sendAll(list, (f) => uploadWebsiteImage(f, purpose), (n, of) => setProgress(`Uploading: ${n} of ${of} done`));
    setProgress('');
    if (input.current) input.current.value = '';
    if (error) onError?.(error?.response?.data?.message || 'A file could not be uploaded. Please try again.');
    if (done.length) onUploaded(done);
  }

  return (
    <>
      <input ref={input} type="file" accept={accept} multiple hidden onChange={e => upload(e.target.files)} />
      <button type="button" className={btn} disabled={disabled || !!progress} onClick={() => input.current?.click()}>{progress || label}</button>
    </>
  );
}

UploadButton.propTypes = {
  purpose: PropTypes.oneOf(['display', 'template']), label: PropTypes.string.isRequired, disabled: PropTypes.bool,
  max: PropTypes.number, onUploaded: PropTypes.func.isRequired, onError: PropTypes.func,
};
