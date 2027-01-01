import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';

import DayWork from '../Components/DayWork';
import Notice from '../Components/Notice';
import { useIsAuthenticated } from '../hooks/useRouteAccess';
import { fetchQrToday, markByQr } from '../services/attendanceService';
import { setStoredToken } from '../utils/authStorage';

const LABELS = { In: 'Start day', 'Lunch Out': 'Go for lunch', 'Lunch In': 'Back from lunch', Out: 'End day' };
const DONE = { In: 'Day started', 'Lunch Out': 'Lunch started', 'Lunch In': 'Back from lunch', Out: 'Day ended' };

const clock = (time) => {
  const [h, m] = String(time || '').split(':');
  if (!/^\d+$/.test(h) || !/^\d+$/.test(m || '')) return time;
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'AM' : 'PM'}`;
};

// Each scan keeps the login alive, so a daily user never needs a new link. It also
// takes away any fuller login this browser had.
const keepSignedIn = (data) => { if (data.token) setStoredToken(data.token); };

/** Complete, or pending with a reason. */
const isAnswered = (answer) => Boolean(answer && (answer.done || answer.reason));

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
  // Ending the day: each task is answered first.
  const [ending, setEnding] = useState(false);
  const [answers, setAnswers] = useState({});

  useEffect(() => {
    if (!signedIn || !code) return undefined;
    let active = true;
    setError('');
    fetchQrToday(code)
      .then(({ data }) => { keepSignedIn(data); if (active) setDay(data) })
      .catch((err) => {
        if (err?.response?.status === 401) return; // signed out: the page opens again
        if (active) setError(err?.response?.data?.message || 'No connection to the MIS. Please check your internet.');
      });
    return () => { active = false; };
  }, [code, signedIn, attempt]);

  if (!signedIn) {
    return (
      <Notice title="Attendance">
        This phone is not set up yet. Ask the admin for your attendance link, open it once in this browser, and then scan the QR again.
      </Notice>
    );
  }

  const work = day?.work || [];
  const left = work.filter((item) => !isAnswered(answers[item.id])).length;

  const mark = async (type) => {
    if (type === 'Out' && work.length && !ending) { setSaved(''); setEnding(true); return; }
    if (type === 'Out' && !window.confirm('End your day now?')) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await markByQr(code, type, type === 'Out' ? work.map(({ id }) => ({ id, ...answers[id] })) : undefined);
      keepSignedIn(data);
      setDay(data);
      setSaved(DONE[type]);
      setEnding(false);
    } catch (err) {
      setSaved('');
      // Work given in the meantime: show it, to be answered too.
      const now = err?.response?.data;
      if (now?.work) { setDay((old) => ({ ...old, work: now.work, reasons: now.reasons })); setEnding(true); }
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

          {ending && (
            <>
              <Typography fontWeight={800}>Before you end the day, mark each task.</Typography>
              <DayWork work={work} reasons={day.reasons} answers={answers} busy={busy} onAnswer={(id, answer) => setAnswers((old) => ({ ...old, [id]: answer }))} />
              <Button size="large" fullWidth variant="contained" disabled={busy || left > 0} onClick={() => mark('Out')} sx={{ py: 1.75, fontSize: '1.05rem', fontWeight: 700 }}>
                {left ? `${left} left to mark` : LABELS.Out}
              </Button>
              <Button disabled={busy} onClick={() => setEnding(false)}>Back</Button>
            </>
          )}

          {!ending && day?.next.map((type) => (
            <Button key={type} size="large" fullWidth disabled={busy} onClick={() => mark(type)}
              variant={type === 'Out' ? 'outlined' : 'contained'} sx={{ py: 1.75, fontSize: '1.05rem', fontWeight: 700 }}>
              {LABELS[type]}
            </Button>
          ))}
          {!ending && day?.work && (work.length
            ? <><Typography fontWeight={800}>Your work ({work.length})</Typography><DayWork work={work} /></>
            : <Typography textAlign="center" color="text.secondary">No pending work.</Typography>)}
          {day && !day.next.length && <Typography textAlign="center" color="text.secondary">Your day is complete.</Typography>}
        </Stack>
      </Paper>
    </Box>
  );
}
