import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import axios from '../../../apiClient';

// ─── Create new design file dialog (the "+" button) ───────────────────────────
export function CreateFileDialog({ open, onClose, onSuccess }) {
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (!open) { setFileName(''); setError(''); } }, [open]);

  const handleSubmit = async () => {
    if (!fileName.trim() || submitting) return;
    setSubmitting(true); setError('');
    try {
      const res = await axios.post('/api/design-files/create-file', { fileName: fileName.trim() });
      onSuccess(`Created "${res.data?.file?.name}" in New Design`, 'success');
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || 'Failed to create file');
    } finally { setSubmitting(false); }
  };

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography fontWeight={700}>New Design File</Typography>
          <IconButton size="small" onClick={onClose} disabled={submitting}><CloseRoundedIcon fontSize="small" /></IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent sx={{ pt: 1 }}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, fontSize: 12 }}>
          Copies the design template into the &quot;1 - New Design&quot; Drive folder under the name you type — it&apos;ll sync down to the local folder like any other file.
        </Typography>
        <TextField
          autoFocus fullWidth size="small" label="File name"
          value={fileName} onChange={(e) => setFileName(e.target.value)}
          disabled={submitting}
          placeholder="e.g. Rahul Visiting Card"
          onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting}>Cancel</Button>
        <Button variant="contained" onClick={handleSubmit} disabled={!fileName.trim() || submitting}
          startIcon={submitting ? <CircularProgress size={14} /> : <AddRoundedIcon />}
        >
          Create
        </Button>
      </DialogActions>
    </Dialog>
  );
}
