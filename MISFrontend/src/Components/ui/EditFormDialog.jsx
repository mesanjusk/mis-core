import PropTypes from 'prop-types';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';

/** The one shape of an edit popup: title, scrolling fields, Cancel and Save always in view. */
export default function EditFormDialog({ open = true, title, subtitle, onClose, onSubmit, submitLabel = 'Save changes', busy = false, disabled = false, maxWidth = 'sm', children }) {
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth={maxWidth} aria-labelledby="edit-form-title">
      <Box component="form" onSubmit={onSubmit} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography id="edit-form-title" component="h2" variant="h6">{title}</Typography>
            {subtitle ? <Typography variant="body2" color="text.secondary" noWrap>{subtitle}</Typography> : null}
          </Box>
          <IconButton aria-label="Close" onClick={onClose} disabled={busy} size="small"><CloseRoundedIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>{children}</Stack>
        </DialogContent>
        <DialogActions sx={{ borderTop: 0 }}>
          <Button type="button" variant="outlined" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || disabled}>{busy ? 'Saving…' : submitLabel}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Two fields side by side, one under the other on phones. */
export function FieldRow({ children }) {
  return <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>{children}</Box>;
}

EditFormDialog.propTypes = {
  open: PropTypes.bool,
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  onClose: PropTypes.func.isRequired,
  onSubmit: PropTypes.func.isRequired,
  submitLabel: PropTypes.string,
  busy: PropTypes.bool,
  disabled: PropTypes.bool,
  maxWidth: PropTypes.string,
  children: PropTypes.node,
};
FieldRow.propTypes = { children: PropTypes.node };
