import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';

import { ROUTES } from '../constants/routes';
import { useIsAuthenticated } from '../hooks/useRouteAccess';
import { fetchQrToday, markByQr } from '../services/attendanceService';
import { isAttendanceOnly, setStoredToken } from '../utils/authStorage';
import { forgetScan, rememberScan } from '../utils/attendanceScan';

const LABELS = { In: 'Start day', 'Lunch Out': 'Go for lunch', 'Lunch In': 'Back from lunch', Out: 'End day' };
const DONE = { In: 'Day started', 'Lunch Out': 'Lunch started', 'Lunch In': 'Back from lunch', Out: 'Day ended' };

const clock = (time) => {
  const [h, m] = String(time || '').split(':');
  if (!/^\d+$/.test(h) || !/^\d+$/.test(m || '')) return time;
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'AM' : 'PM'}`;
};

// Each scan keeps the login alive, so a daily user is never asked again.
const keepSignedIn = (data) => { if (data.token) setStoredToken(data.token); };

/** Opened on a phone by scanning the QR printed in the office. */
export default function AttendanceScan() {
  const [params] = useSearchParams();
  const code = params.get('code') || '';
  const signedIn = useIsAuthenticated();
  const [day, setDay] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Before the redirect below runs, so the login page can find it.
  if (!signedIn && code) rememberScan(code);

  useEffect(() => {
    if (!signedIn || !code) return undefined;
    let active = true;
    rememberScan(code);
    setError('');
    fetchQrToday(code)
      .then(({ data }) => { keepSignedIn(data); if (active) { setDay(data); forgetScan(); } })
      .catch((err) => {
        if (err?.response?.status === 401) return; // on the way to login
        forgetScan();
        if (active) setError(err?.response?.data?.message || 'No connection to the MIS. Please check your internet.');
      });
    return () => { active = false; };
  }, [code, signedIn, attempt]);

  if (!signedIn) return <Navigate to={ROUTES.LOGIN} replace />;

  const mark = async (type) => {
    if (type === 'Out' && !window.confirm('End your day now?')) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await markByQr(code, type);
      keepSignedIn(data);
      setDay(data);
      setSaved(DONE[type]);
    } catch (err) {
      setSaved('');
      setError(err?.response?.data?.message || 'No connection to the MIS. Your attendance may not be saved. Please check again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ width: '100%', maxWidth: 420, p: 3, borderRadius: 3 }}>
        <Stack spacing={2}>
          <Box textAlign="center">
            <Typography variant="body2" color="text.secondary">Attendance</Typography>
            {day && <Typography variant="h5" fontWeight={800}>{day.name}</Typography>}
          </Box>

          {saved && <Alert severity="success">{saved}. Attendance saved.</Alert>}
          {error && (
            <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>Check again</Button>}>
              {error}
            </Alert>
          )}
          {!code && <Alert severity="info">Scan the QR in the office to mark your attendance.</Alert>}
          {code && !day && !error && <Box textAlign="center" py={3}><CircularProgress size={32} /></Box>}

          {day?.marks.map((entry) => (
            <Stack key={entry.Type} direction="row" justifyContent="space-between">
              <Typography>{DONE[entry.Type] || entry.Type}</Typography>
              <Typography fontWeight={700}>{clock(entry.Time)}</Typography>
            </Stack>
          ))}

          {day?.next.map((type) => (
            <Button key={type} size="large" fullWidth disabled={busy} onClick={() => mark(type)}
              variant={type === 'Out' ? 'outlined' : 'contained'} sx={{ py: 1.75, fontSize: '1.05rem', fontWeight: 700 }}>
              {LABELS[type]}
            </Button>
          ))}
          {day && !day.next.length && <Typography textAlign="center" color="text.secondary">Your day is complete.</Typography>}

          {!isAttendanceOnly() && <Button component={Link} to={ROUTES.HOME} size="small">Open MIS</Button>}
        </Stack>
      </Paper>
    </Box>
  );
}
