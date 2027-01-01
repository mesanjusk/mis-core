import { useState } from 'react';
import {
  Alert, Box, Button, Chip, LinearProgress, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import axios from '../apiClient';
import OldCustomers from '../Components/OldCustomers';
import { SHEETS, downloadTemplate, readWorkbook, savingParts } from '../utils/excelUpload';

// The new MIS starts on this day; the date can be changed on the screen.
const START_DATE = '2027-01-01';
const MAX_BYTES = 5 * 1024 * 1024;
const KEYS = Object.keys(SHEETS);
const LOOK = {
  new: { label: 'will be added', color: 'info' },
  saved: { label: 'saved', color: 'success' },
  skip: { label: 'skipped', color: 'default' },
  error: { label: 'to fix', color: 'error' },
};
const ORDER = ['error', 'new', 'saved', 'skip'];
const SHOWN = 200;

const messageOf = (err, fallback) => err?.response?.data?.message || err?.response?.data?.error || fallback;
const count = (rows, status) => rows.filter((r) => r.status === status).length;

function SheetResult({ title, rows }) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.row - b.row);
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
        <Typography variant="subtitle1" fontWeight={700}>{title}</Typography>
        {ORDER.filter((s) => count(rows, s)).map((s) => (
          <Chip key={s} size="small" color={LOOK[s].color} label={`${count(rows, s)} ${LOOK[s].label}`} />
        ))}
      </Stack>
      <TableContainer sx={{ maxHeight: 360 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow><TableCell>Row</TableCell><TableCell>Name</TableCell><TableCell>Result</TableCell></TableRow>
          </TableHead>
          <TableBody>
            {sorted.slice(0, SHOWN).map((r) => (
              <TableRow key={r.row}>
                <TableCell>{r.row}</TableCell>
                <TableCell>{r.name || '—'}</TableCell>
                <TableCell sx={{ color: r.status === 'error' ? 'error.main' : undefined }}>{r.message || LOOK[r.status].label}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {rows.length > SHOWN && <Typography variant="caption" color="text.secondary">Showing the first {SHOWN} of {rows.length} rows.</Typography>}
    </Paper>
  );
}

export default function ExcelUpload() {
  const [openingDate, setOpeningDate] = useState(START_DATE);
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  const choose = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setError(''); setResult(null); setFile(null); setDone(false);
    if (picked.size > MAX_BYTES) return setError('This file is larger than 5 MB.');
    setBusy('Checking the file…');
    try {
      const { problems, ...rows } = readWorkbook(await picked.arrayBuffer());
      if (problems.length) return setError(problems.join('\n'));
      const { data } = await axios.post('/api/excel-upload', { ...rows, openingDate: START_DATE });
      setFile(rows);
      setResult(data.result);
    } catch (err) {
      setError(messageOf(err, err?.isAxiosError ? 'The server did not answer. Try again.' : 'This file could not be read. Save it as .xlsx and try again.'));
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setError(''); setBusy('Saving…'); setProgress(0);
    const parts = savingParts(file, result);
    const latest = Object.fromEntries(KEYS.map((key) => [key, new Map((result[key] || []).map((r) => [r.row, r]))]));
    try {
      for (const [i, part] of parts.entries()) {
        const { data } = await axios.post('/api/excel-upload', { ...part, openingDate, save: true }, { timeout: 120000 });
        for (const key of KEYS) (data.result[key] || []).forEach((r) => latest[key].set(r.row, r));
        setProgress(Math.round(((i + 1) / parts.length) * 100));
      }
      setDone(true);
    } catch (err) {
      setError(`${messageOf(err, 'The server did not answer.')} Some rows may already be saved. Upload the same file again: saved rows are skipped.`);
      setFile(null);
    } finally {
      setResult((old) => ({ ...old, ...Object.fromEntries(KEYS.map((key) => [key, [...latest[key].values()]])) }));
      setBusy('');
    }
  };

  const all = result ? KEYS.flatMap((key) => result[key] || []) : [];
  const ready = count(all, 'new');
  const wrong = count(all, 'error');
  const newGroups = result && !done ? [...result.newGroups.customers, ...result.newGroups.items] : [];

  return (
    <Box sx={{ p: { xs: 1, md: 2 }, maxWidth: 1000, mx: 'auto' }}>
      <Typography variant="h5" fontWeight={900}>Excel Upload</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Add many customers, items, prices, orders and enquiries from one Excel file. Names already in the MIS are not changed.
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, mb: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
          <Button variant="outlined" startIcon={<DownloadRoundedIcon />} onClick={downloadTemplate}>1. Get the Excel file</Button>
          <TextField
            type="date" size="small" label="Opening balance date" value={openingDate} disabled={Boolean(busy)}
            onChange={(e) => setOpeningDate(e.target.value)} InputLabelProps={{ shrink: true }}
          />
          <Button variant="contained" component="label" startIcon={<UploadFileRoundedIcon />} disabled={Boolean(busy)}>
            2. Choose the filled file
            <input type="file" accept=".xlsx,.xls" hidden onChange={choose} aria-label="Excel file" />
          </Button>
        </Stack>
      </Paper>

      <OldCustomers />

      {busy && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="body2" sx={{ mb: 0.5 }}>{busy} Keep this page open.</Typography>
          <LinearProgress variant={busy === 'Saving…' ? 'determinate' : 'indeterminate'} value={progress} />
        </Box>
      )}
      {error && <Alert severity="error" sx={{ mb: 2, whiteSpace: 'pre-line' }}>{error}</Alert>}

      {result && (
        <Stack spacing={2}>
          {done && (
            <Alert severity={wrong ? 'warning' : 'success'}>
              {count(all, 'saved')} rows saved.{wrong ? ` ${wrong} rows were not saved: fix them in the file and upload it again.` : ''}
            </Alert>
          )}
          {!done && result.testing && result.orders?.length > 0 && (
            <Alert severity="warning">This MIS is still in test mode. Orders saved now are deleted when you press “Go live”. Go live first (Admin &gt; Test and go live), then upload this file.</Alert>
          )}
          {newGroups.length > 0 && (
            <Alert severity="info">New groups will be made: {newGroups.join(', ')}. If one is a spelling mistake, fix the file first.</Alert>
          )}
          {!done && file && (
            <Box>
              <Button variant="contained" size="large" onClick={save} disabled={!ready || !openingDate || Boolean(busy)}>
                3. Save {ready} rows
              </Button>
              {wrong > 0 && <Typography variant="body2" color="error" sx={{ mt: 1 }}>{wrong} rows need fixing and will not be saved now.</Typography>}
            </Box>
          )}
          {KEYS.map((key) => <SheetResult key={key} title={SHEETS[key].title} rows={result[key] || []} />)}
        </Stack>
      )}
    </Box>
  );
}
