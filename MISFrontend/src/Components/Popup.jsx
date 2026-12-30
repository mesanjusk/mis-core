import PropTypes from 'prop-types';
import { Dialog, DialogContent, DialogTitle, IconButton, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';

/** A list or view opened from a card; the whole screen on phones. */
export default function Popup({ open, title, subtitle, onClose, maxWidth = 'sm', children }) {
  const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth={maxWidth} fullScreen={phone} aria-label={title}>
      <DialogTitle component="div" sx={{ py: 1.25, pr: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Stack sx={{ minWidth: 0 }}>
            <Typography component="h2" fontWeight={800} noWrap>{title}</Typography>
            {subtitle && <Typography variant="caption" color="text.secondary">{subtitle}</Typography>}
          </Stack>
          <IconButton aria-label="Close" onClick={onClose}><CloseRoundedIcon fontSize="small" /></IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent sx={{ p: { xs: 1, sm: 1.5 }, pt: { xs: '8px !important', sm: '12px !important' } }}>{children}</DialogContent>
    </Dialog>
  );
}

Popup.propTypes = {
  open: PropTypes.bool.isRequired, title: PropTypes.string.isRequired, subtitle: PropTypes.string,
  onClose: PropTypes.func.isRequired, maxWidth: PropTypes.string, children: PropTypes.node,
};
