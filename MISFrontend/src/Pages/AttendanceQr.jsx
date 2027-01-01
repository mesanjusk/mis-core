import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import PrintRoundedIcon from '@mui/icons-material/PrintRounded';
import QRCode from 'react-qr-code';
import { useReactToPrint } from 'react-to-print';
import toast from 'react-hot-toast';

import StaffLoginLinks from '../Components/StaffLoginLinks';
import { createQrCode, fetchQrCode } from '../services/attendanceService';
import { scanPathFor } from '../utils/attendanceScan';

/** The poster as an A4 picture at 300 dpi, to print anywhere. */
async function downloadPoster(svg) {
  const copy = svg.cloneNode(true);
  copy.setAttribute('width', 1600);
  copy.setAttribute('height', 1600);
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await picture.decode();

  const canvas = document.createElement('canvas');
  canvas.width = 2480;
  canvas.height = 3508;
  const draw = canvas.getContext('2d');
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = '#000';
  draw.textAlign = 'center';
  draw.font = 'bold 190px Arial, sans-serif';
  draw.fillText('Mark your attendance', 1240, 650);
  draw.drawImage(picture, 440, 900, 1600, 1600);
  draw.font = '100px Arial, sans-serif';
  draw.fillText('Scan with your phone camera', 1240, 2780);

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = 'attendance-qr.png';
  link.click();
}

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

  const scanLink = `${window.location.origin}${scanPathFor(code || '')}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(scanLink);
      toast.success('Attendance link copied.');
    } catch {
      toast.error('Could not copy the link.');
    }
  };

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
        attendance. Each phone needs its link from below once, before the first scan. A phone that scans opens attendance only, also for an admin.
      </Typography>

      {code && (
        <Paper variant="outlined">
          <Box ref={poster} sx={{ p: 5, textAlign: 'center', bgcolor: '#fff', color: '#000' }}>
            <Typography sx={{ fontSize: 34, fontWeight: 900, mb: 3 }}>Mark your attendance</Typography>
            <QRCode value={scanLink} size={320} style={{ display: 'block', margin: '0 auto', width: '100%', maxWidth: 320, height: 'auto' }} />
            <Typography sx={{ fontSize: 18, mt: 3 }}>Scan with your phone camera</Typography>
          </Box>
        </Paper>
      )}
      {code && <Typography variant="caption" color="text.secondary">Opens {window.location.origin}</Typography>}

      <Stack direction="row" gap={1} flexWrap="wrap">
        {code && <Button variant="contained" startIcon={<PrintRoundedIcon />} onClick={() => print()}>Print</Button>}
        {code && (
          <Button variant="outlined" startIcon={<DownloadRoundedIcon />}
            onClick={() => downloadPoster(poster.current.querySelector('svg')).catch(() => toast.error('Could not make the picture. Please use Print.'))}>
            Download for printing
          </Button>
        )}
        {code && <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={copyLink}>Copy attendance link</Button>}
        <Button variant={code ? 'outlined' : 'contained'} disabled={busy} onClick={create}>
          {code ? 'Make a new QR' : 'Create the QR'}
        </Button>
      </Stack>

      {code && (
        <Typography variant="body2" color="text.secondary">
          The attendance link is for phones that cannot scan. It also works outside the office, so send it only to those people. “Make a new QR” stops it.
        </Typography>
      )}

      <StaffLoginLinks />
    </Stack>
  );
}
