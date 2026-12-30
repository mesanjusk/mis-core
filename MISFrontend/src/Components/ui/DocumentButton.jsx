import PropTypes from 'prop-types';
import { Button } from '@mui/material';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import PrintRoundedIcon from '@mui/icons-material/PrintRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import PictureAsPdfRoundedIcon from '@mui/icons-material/PictureAsPdfRounded';

const ICONS = { whatsapp: WhatsAppIcon, share: LinkRoundedIcon, copy: ContentCopyRoundedIcon, print: PrintRoundedIcon, download: DownloadRoundedIcon, pdf: PictureAsPdfRoundedIcon };

/** A button under an invoice, voucher or statement preview. */
export default function DocumentButton({ kind, primary = false, ...props }) {
  const Icon = ICONS[kind];
  return <Button type="button" fullWidth variant={primary ? 'contained' : 'outlined'} startIcon={<Icon />} {...props} />;
}
DocumentButton.propTypes = { kind: PropTypes.oneOf(Object.keys(ICONS)).isRequired, primary: PropTypes.bool };
