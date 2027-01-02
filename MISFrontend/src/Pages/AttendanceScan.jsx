import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';

import DayTask from '../Components/DayTask';
import DayWork from '../Components/DayWork';
import Notice from '../Components/Notice';
import { useIsAuthenticated } from '../hooks/useRouteAccess';
import { answerWork, fetchQrToday, markByQr } from '../services/attendanceService';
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

// The server sleeps when nobody uses it, and takes a minute or two to start.
const RETRY_MS = 5_000;
const GIVE_UP_MS = 150_000;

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
  const [task, setTask] = useState(null);
  const [note, setNote] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!signedIn || !code) return undefined;
    let active = true;
    let timer;
    const began = Date.now();
    setError('');
    setStarting(false);
    const load = async () => {
      try {
        const { data } = await fetchQrToday(code);
        keepSignedIn(data);
        if (!active) return;
        setStarting(false);
        setDay(data);
      } catch (err) {
        if (!active || err?.response?.status === 401) return; // 401, signed out: the page opens again
        const message = err?.response?.data?.message;
        // Only the MIS itself sends a message. Without one it has not answered yet.
        const waiting = !message && navigator.onLine && Date.now() - began < GIVE_UP_MS;
        setStarting(waiting);
        if (waiting) timer = setTimeout(load, RETRY_MS);
        else if (message) setError(message);
        else setError(navigator.onLine ? 'The MIS server is not answering. Please tell the admin.' : 'No internet on this phone. Please turn it on and check again.');
      }
    };
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [code, signedIn, attempt]);

  // The page often stays open: when it is looked at again, show the day as it is
  // now. On a new day that is a new start with the fixed tasks open again.
  useEffect(() => {
    const again = () => { if (!document.hidden && !task && !busy) { setSaved(''); setAttempt((n) => n + 1); } };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [task, busy]);

  if (!signedIn) {
    return (
      <Notice title="Attendance">
        This phone is not set up yet. Ask the admin for your attendance link, open it once in this browser, and then scan the QR again.
      </Notice>
    );
  }

  const work = day?.work || [];
  // A design nobody has is shown too, but it does not hold up the day.
  const needed = work.filter((item) => !item.optional || item.answer);
  const left = needed.filter((item) => !item.answer).length;

  const failed = (err, text) => {
    const now = err?.response?.data;
    // The list changed in the meantime: show it as it is now.
    if (now?.work) setDay((old) => ({ ...old, work: now.work, reasons: now.reasons }));
    setError(now?.message || text);
  };

  const answer = async (given) => {
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const { data } = await answerWork(code, { id: task.id, ...given });
      keepSignedIn(data);
      setDay(data);
      setTask(null);
    } catch (err) {
      failed(err, 'No connection to the MIS. This was not saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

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
      failed(err, 'No connection to the MIS. Your attendance may not be saved. Please check again.');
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
          {note && <Alert severity="success" onClose={() => setNote('')}>{note}</Alert>}
          {starting && <Alert severity="info">The MIS server is starting. This can take 1–2 minutes. Please keep this page open; it tries again by itself.</Alert>}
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
            <Button key={type} size="large" fullWidth disabled={busy || (type === 'Out' && left > 0)} onClick={() => mark(type)}
              variant={type === 'Out' ? 'outlined' : 'contained'} sx={{ py: 1.75, fontSize: '1.05rem', fontWeight: 700 }}>
              {LABELS[type]}
            </Button>
          ))}
          {left > 0 && day.next.includes('Out') && (
            <Typography variant="body2" textAlign="center" color="text.secondary">“End day” opens when every task is complete, pending or given to someone. {left} left.</Typography>
          )}
          {day?.work && (work.length
            ? (
              <>
                <Box>
                  <Typography fontWeight={800}>Your tasks today: {needed.length - left} of {needed.length} marked</Typography>
                  <Typography variant="body2" color="text.secondary">Tap a task to mark it.</Typography>
                </Box>
                <DayWork work={work} busy={busy} onOpen={(item) => { setError(''); setTask(item); }} />
              </>
            )
            : <Typography textAlign="center" color="text.secondary">No pending work.</Typography>)}
          {day && !day.next.length && <Typography textAlign="center" color="text.secondary">Your day is complete.</Typography>}
        </Stack>
      </Paper>
      {task && <DayTask item={task} reasons={day.reasons || []} people={day.people || []} busy={busy} error={error} code={code} onAnswer={answer} onBusy={setBusy}
        onPhotoSaved={(data) => { keepSignedIn(data); setDay(data); setNote(`Day Book: ${data.message}`); setTask(null); }} onClose={() => { setError(''); setTask(null); }} />}
    </Box>
  );
}
