import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import BankParts from './accounts/BankParts';
import EntryRow from './accounts/DayBookRow';
import { readDayBook, saveDayBook } from '../services/attendanceService';
import { amountOf, isEmpty, likelyRows, newRow, pageCheck, smallerPhoto } from '../utils/diaryRows';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

/** The Day Book task on a phone: photograph the page, check what was read, save it. */
export default function DayBookPhoto({ code, id, again, onSaved, onBusy }) {
  const [photo, setPhoto] = useState('');
  const [page, setPage] = useState(null); // { date, opening, closing, rows }
  const [doing, setDoing] = useState('');
  const [error, setError] = useState('');
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const run = async (name, work, text) => {
    setDoing(name);
    onBusy(true);
    setError('');
    try { await work(); } catch (err) { setError(err?.response?.data?.message || text); } finally { setDoing(''); onBusy(false); }
  };
  const take = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhoto(URL.createObjectURL(file));
    setPage(null);
    run('read', async () => {
      const { data } = await readDayBook(code, id, await smallerPhoto(file));
      const { date, opening_balance, closing_balance, rows, banks } = data.result;
      setPage({ banks, date: date || '', opening: opening_balance ?? '', closing: closing_balance ?? '', rows: rows.map((row) => newRow(row)) });
    }, 'The photo could not be read. Please take it again.');
  };
  const save = () => run('save', async () => {
    const { data } = await saveDayBook(code, id, { date: page.date, opening_balance: page.opening, closing_balance: page.closing, rows: page.rows.filter((row) => !isEmpty(row)) });
    onSaved(data);
  }, 'No connection to the MIS. This was not saved. Please try again.');

  const set = (field) => (event) => setPage((p) => ({ ...p, [field]: event.target.value }));
  const changeRow = (rowId, fields) => setPage((p) => ({ ...p, rows: p.rows.map((row) => (row.id === rowId ? { ...row, ...fields } : row)) }));
  const check = page && pageCheck(page);
  const suspects = new Set(check?.difference ? likelyRows(page.rows, check.difference).map((row) => row.id) : []);

  return (
    <Stack spacing={1.25}>
      {/* `capture` opens the camera itself, not the gallery. */}
      <Button component="label" fullWidth size="large" disabled={Boolean(doing)} variant={page ? 'outlined' : 'contained'} startIcon={<PhotoCameraRoundedIcon />} sx={{ py: 1.25 }}>
        {photo ? 'Take the photo again' : again ? 'Photo of another page' : 'Take photo of the Day Book'}
        <input type="file" accept="image/*" capture="environment" hidden onChange={take} disabled={Boolean(doing)} aria-label="Take photo of the Day Book" />
      </Button>
      {!photo && <Typography variant="body2" color="text.secondary">Hold the phone straight above the page, in good light, with the date, opening and closing balance in the photo.</Typography>}
      {photo && <Box component="img" src={photo} alt="Page of the Day Book" sx={{ width: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 2, bgcolor: 'grey.100' }} />}
      {doing === 'read' && <Stack direction="row" gap={1} alignItems="center" justifyContent="center"><CircularProgress size={20} /><Typography>Reading the page…</Typography></Stack>}
      {page && (
        <>
          <Typography fontWeight={700}>Compare each line with the page</Typography>
          <BankParts banks={page.banks} />
          <TextField label="Date of the page" type="date" size="small" value={page.date} onChange={set('date')} error={!page.date} InputLabelProps={{ shrink: true }} />
          <Stack direction="row" gap={1}>
            <TextField label="Opening cash" size="small" value={page.opening} onChange={set('opening')} inputProps={{ inputMode: 'decimal' }} InputLabelProps={{ shrink: true }} sx={{ flex: 1 }} />
            <TextField label="Closing cash" size="small" value={page.closing} onChange={set('closing')} inputProps={{ inputMode: 'decimal' }} InputLabelProps={{ shrink: true }} sx={{ flex: 1 }} />
          </Stack>
          {check.known && (check.difference
            ? <Alert severity="error">The cash does not agree. By the lines the closing cash is {money(check.expected)}, but {money(amountOf(page.closing))} is written. Check the amounts, and Received or Paid.</Alert>
            : <Alert severity="success">The cash agrees with the closing balance.</Alert>)}
          {!check.known && <Alert severity="info">Enter the opening and the closing cash, so the lines can be checked.</Alert>}
          {page.rows.map((row, index) => (
            <EntryRow key={row.id} row={row} number={index + 1} marked={suspects.has(row.id)} onChange={(fields) => changeRow(row.id, fields)}
              onRemove={() => setPage((p) => ({ ...p, rows: p.rows.filter((r) => r.id !== row.id) }))} />
          ))}
          <Button startIcon={<AddRoundedIcon />} onClick={() => setPage((p) => ({ ...p, rows: [...p.rows, newRow()] }))}>Add a line</Button>
          {check.incomplete > 0 && <Alert severity="error">The lines marked red need a name, an amount, or Received / Paid.</Alert>}
        </>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {page && (
        <Button variant="contained" color={check.difference ? 'warning' : 'success'} size="large" fullWidth onClick={save} sx={{ py: 1.25 }}
          disabled={Boolean(doing) || !page.date || !check.count || check.incomplete > 0}>
          {doing === 'save' ? 'Saving…' : `Save ${check.count} lines in the Day Book${check.difference ? ' with the difference' : ''}`}
        </Button>
      )}
    </Stack>
  );
}

DayBookPhoto.propTypes = { code: PropTypes.string.isRequired, id: PropTypes.string.isRequired, again: PropTypes.bool, onSaved: PropTypes.func.isRequired, onBusy: PropTypes.func.isRequired };
