import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import PrintRoundedIcon from '@mui/icons-material/PrintRounded';
import QRCode from 'react-qr-code';
import { useReactToPrint } from 'react-to-print';
import toast from 'react-hot-toast';

import { createQrCode, fetchQrCode } from '../services/attendanceService';
import { scanPathFor } from '../utils/attendanceScan';

/** The one attendance QR to print and put up in the office. */
export default function AttendanceQr() {
  const [code, setCode] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const poster = useRef(null);
  const print = useReactToPrint({ contentRef: poster, documentTitle: 'Attendance QR' });

  useEffect(() => {
    fetchQrCode()
      .then(({ data }) => setCode(data.code))
      .catch((err) => setError(err?.response?.data?.message || 'Could not load the QR.'));
  }, []);

  const create = async () => {
    if (code && !window.confirm('Make a new QR? The printed one will stop working and you must print again.')) return;
    setBusy(true);
    try {
      const { data } = await createQrCode();
      setCode(data.code);
      toast.success('New QR is ready. Please print it.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not make the QR.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert severity="error">{error}</Alert>;
  if (code === null) return <Box textAlign="center" py={6}><CircularProgress size={32} /></Box>;

  return (
    <Stack spacing={2} sx={{ maxWidth: 560, mx: 'auto', p: 2 }}>
      <Typography variant="h6" fontWeight={800}>Attendance QR</Typography>
      <Typography variant="body2" color="text.secondary">
        Print this once and put it up in the office. Staff scan it with their phone camera and mark their own
        attendance. They sign in to the MIS the first time only, until their login expires.
      </Typography>

      {code && (
        <Paper variant="outlined">
          <Box ref={poster} sx={{ p: 5, textAlign: 'center', bgcolor: '#fff', color: '#000' }}>
            <Typography sx={{ fontSize: 34, fontWeight: 900, mb: 3 }}>Mark your attendance</Typography>
            <QRCode value={`${window.location.origin}${scanPathFor(code)}`} size={320} style={{ display: 'block', margin: '0 auto', width: '100%', maxWidth: 320, height: 'auto' }} />
            <Typography sx={{ fontSize: 18, mt: 3 }}>Scan with your phone camera</Typography>
          </Box>
        </Paper>
      )}
      {code && <Typography variant="caption" color="text.secondary">Opens {window.location.origin}</Typography>}

      <Stack direction="row" spacing={1}>
        {code && <Button variant="contained" startIcon={<PrintRoundedIcon />} onClick={() => print()}>Print</Button>}
        <Button variant={code ? 'outlined' : 'contained'} disabled={busy} onClick={create}>
          {code ? 'Make a new QR' : 'Create the QR'}
        </Button>
      </Stack>
    </Stack>
  );
}
