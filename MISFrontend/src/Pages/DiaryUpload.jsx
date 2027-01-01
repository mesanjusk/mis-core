import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Stack,
  TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import ImageRoundedIcon from '@mui/icons-material/ImageRounded';
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import axios from '../apiClient';
import { ROUTES } from '../constants/routes';
import { amountOf, isComplete, isEmpty, likelyRows, newRow, pageCheck, pageFromCsv, smallerPhoto } from '../utils/diaryRows';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const wait = { timeout: 180000 };
const PAGES = 6;
const SAMPLE = 'date,time,party,amount,direction,book,mode,checked,notes\n2027-01-01,OB,,305,in,cash,cash,no,\n2027-01-01,8,Asha Patil,"3,000",in,cash,cash,yes,\n2027-01-01,8,Tea,60,out,cash,cash,no,\n2027-01-01,CB,,3245,out,cash,cash,no,';

function EntryRow({ row, number, marked, onChange, onRemove }) {
  const set = (field) => (event) => onChange({ [field]: event.target.value });
  const incomplete = !isEmpty(row) && !isComplete(row);
  return (
    <Box
      role="group"
      aria-label={`Entry ${number}`}
      sx={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, p: 1, borderRadius: 2, border: '1px solid',
        borderColor: incomplete ? 'error.main' : row.unsure || marked ? 'warning.main' : 'divider',
        bgcolor: incomplete ? 'error.50' : row.unsure || marked ? 'warning.50' : 'background.paper',
      }}
    >
      <TextField label="Name or purpose" size="small" value={row.party} onChange={set('party')} error={incomplete && !String(row.party).trim()} sx={{ flex: '2 1 170px' }} />
      <TextField
        label="Amount" size="small" value={row.amount} onChange={set('amount')} inputProps={{ inputMode: 'decimal' }}
        error={Boolean(String(row.amount).trim()) && amountOf(row.amount) === null} sx={{ flex: '1 1 95px', maxWidth: 150 }}
      />
      <ToggleButtonGroup exclusive size="small" value={row.direction || null} onChange={(_, value) => value && onChange({ direction: value })} aria-label="Received or paid">
        <ToggleButton value="in" color="success" sx={{ textTransform: 'none', px: 1.25 }}>Received</ToggleButton>
        <ToggleButton value="out" color="error" sx={{ textTransform: 'none', px: 1.25 }}>Paid</ToggleButton>
      </ToggleButtonGroup>
      <ToggleButtonGroup
        exclusive size="small" value={row.book} aria-label="Cash or bank"
        onChange={(_, value) => value && onChange({ book: value, mode: value === 'cash' ? 'cash' : row.mode === 'cash' ? 'upi' : row.mode })}
      >
        <ToggleButton value="cash" sx={{ textTransform: 'none', px: 1.25 }}>Cash</ToggleButton>
        <ToggleButton value="bank" color="info" sx={{ textTransform: 'none', px: 1.25 }}>Bank</ToggleButton>
      </ToggleButtonGroup>
      <TextField label="Note" size="small" value={row.notes} onChange={set('notes')} sx={{ flex: '1 1 110px' }} />
      {row.unsure && !incomplete && (
        <Button size="small" color="warning" onClick={() => onChange({ unsure: false })} sx={{ textTransform: 'none' }}>Hard to read. Correct?</Button>
      )}
      <Tooltip title="Remove this line">
        <IconButton size="small" onClick={onRemove} aria-label={`Remove entry ${number}`}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
      </Tooltip>
    </Box>
  );
}

export default function DiaryUpload() {
  const navigate = useNavigate();
  const [photos, setPhotos] = useState([]);
  const [reading, setReading] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [page, setPage] = useState(null); // { date, opening, closing, rows }
  const [saved, setSaved] = useState(null); // what the day already has
  const [askDay, setAskDay] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const photosRef = useRef([]);
  const user = localStorage.getItem('User_name') || 'user';

  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((photo) => photo.url && URL.revokeObjectURL(photo.url)), []);

  const date = page?.date || '';
  useEffect(() => {
    setSaved(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
    let current = true;
    axios.get(`/api/diary/day?date=${date}`, { cache: false })
      .then((res) => { if (current) setSaved(res.data?.result || null); })
      .catch(() => {});
    return () => { current = false; };
  }, [date]);

  const openPage = (read) => {
    setError('');
    setPage({
      date: read.date || '', opening: read.opening_balance ?? '', closing: read.closing_balance ?? '',
      rows: (read.rows || []).map((row) => newRow(row)),
    });
  };
  const changeRow = (id, fields) => setPage((p) => ({ ...p, rows: p.rows.map((row) => (row.id === id ? { ...row, ...fields } : row)) }));
  const removeRow = (id) => setPage((p) => ({ ...p, rows: p.rows.filter((row) => row.id !== id) }));
  const set = (field) => (event) => setPage((p) => ({ ...p, [field]: event.target.value }));

  const addPhotos = (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    setError('');
    setPhotos((now) => [...now, ...files.map((file) => ({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '' }))].slice(0, PAGES));
  };

  const readPhotos = async () => {
    setReading(true);
    setError('');
    try {
      const form = new FormData();
      for (const photo of photos) form.append('file', await smallerPhoto(photo.file));
      const res = await axios.post('/api/diary/upload-image', form, { ...wait, headers: { 'Content-Type': 'multipart/form-data' } });
      openPage(res.data.result);
    } catch (err) {
      setError(err?.response?.data?.message || 'The photo could not be read. Please try again.');
    } finally {
      setReading(false);
    }
  };

  const readCsv = (text) => {
    setCsvText(text);
    const read = pageFromCsv(text);
    if (read.error) setError(read.error);
    else { openPage(read); setCsvOpen(false); }
  };
  const chooseCsv = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => readCsv(ev.target.result);
    reader.readAsText(file);
  };

  const save = async (existing) => {
    setSaving(true);
    setAskDay(null);
    setError('');
    try {
      const res = await axios.post('/api/diary/upload-csv', {
        uploaded_by: user, date: page.date, opening_balance: page.opening, closing_balance: page.closing,
        rows: page.rows.filter((row) => !isEmpty(row)),
        ...(existing ? { existing } : {}),
      });
      navigate(`${ROUTES.DAY_BOOK}/${res.data.result.diary_uuid}`);
    } catch (err) {
      if (err?.response?.data?.code === 'DAY_EXISTS') setAskDay(err.response.data);
      else setError(err?.response?.data?.message || 'The entries could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const check = page ? pageCheck(page) : null;
  const suspects = check?.difference ? likelyRows(page.rows, check.difference) : [];
  const suspectIds = new Set(suspects.map((row) => row.id));
  const openingGap = page && saved?.previous && amountOf(page.opening) !== null ? amountOf(page.opening) - saved.previous.closing_balance : 0;
  const closed = saved?.existing?.status === 'confirmed';
  const canSave = page && page.date && check.count > 0 && !check.incomplete && !closed && !saving;
  const pictures = photos.filter((photo) => photo.url);

  return (
    <Box sx={{ p: { xs: 1, md: 2 }, maxWidth: 1400, mx: 'auto' }}>
      <Stack direction="row" spacing={1.5} justifyContent="space-between" alignItems="flex-start" sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h5" fontWeight={900}>Day Book Entry</Typography>
          <Typography variant="body2" color="text.secondary">Take a photo of the page, check the entries, and save them as a draft.</Typography>
        </Box>
        <Button variant="outlined" onClick={() => navigate(ROUTES.DAY_BOOK)} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>View Day Book</Button>
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, mb: 2 }}>
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button variant={photos.length ? 'outlined' : 'contained'} component="label" startIcon={<PhotoCameraRoundedIcon />} disabled={reading || photos.length >= PAGES}>
            {photos.length ? 'Photo of next page' : 'Take photo'}
            <input type="file" accept="image/*" capture="environment" hidden onChange={addPhotos} aria-label="Take photo" />
          </Button>
          <Button variant="outlined" component="label" startIcon={<ImageRoundedIcon />} disabled={reading || photos.length >= PAGES}>
            Choose photos or PDF
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,.pdf" hidden onChange={addPhotos} aria-label="Choose photos or PDF" />
          </Button>
          {!page && (
            <>
              <Button startIcon={<EditNoteRoundedIcon />} onClick={() => openPage({ rows: [{}, {}, {}] })}>Type the entries</Button>
              <Button startIcon={<UploadFileRoundedIcon />} onClick={() => setCsvOpen((now) => !now)}>Use a CSV</Button>
            </>
          )}
        </Stack>
        {!photos.length && !page && (
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
            Hold the phone straight above the page, with the date, the opening and the closing balance in the photo. Up to {PAGES} pages of one day.
          </Typography>
        )}
        {photos.length > 0 && (
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ mt: 1.5 }}>
            {photos.map((photo, index) => (
              <Chip key={photo.url || photo.file.name} label={`Page ${index + 1}`} onDelete={reading ? undefined : () => setPhotos((now) => now.filter((p) => p !== photo))}
                avatar={photo.url ? <Box component="img" src={photo.url} alt="" sx={{ objectFit: 'cover' }} /> : undefined} />
            ))}
            <Button variant="contained" onClick={readPhotos} disabled={reading} startIcon={reading ? <CircularProgress size={16} color="inherit" /> : null}>
              {reading ? 'Reading…' : page ? 'Read again' : `Read ${photos.length === 1 ? 'the page' : `${photos.length} pages`}`}
            </Button>
          </Stack>
        )}
        {csvOpen && !page && (
          <Stack spacing={1} sx={{ mt: 2 }}>
            <Button variant="outlined" component="label" sx={{ alignSelf: 'flex-start' }}>
              Choose CSV file
              <input type="file" accept=".csv,text/csv" hidden onChange={chooseCsv} aria-label="Choose CSV file" />
            </Button>
            <TextField label="Or paste the CSV" multiline minRows={5} maxRows={12} fullWidth size="small" placeholder={SAMPLE} value={csvText}
              onChange={(e) => setCsvText(e.target.value)} InputLabelProps={{ shrink: true }} inputProps={{ style: { fontFamily: 'monospace', fontSize: 12 } }} />
            <Button variant="contained" disabled={!csvText.trim()} onClick={() => readCsv(csvText)} sx={{ alignSelf: 'flex-start' }}>Check the entries</Button>
          </Stack>
        )}
      </Paper>

      {error && <Alert severity="error" sx={{ mb: 2, borderRadius: 3 }}>{error}</Alert>}

      {page && (
        <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} alignItems="flex-start">
          {pictures.length > 0 && (
            <Box sx={{ width: { xs: '100%', lg: '38%' }, flexShrink: 0, position: { lg: 'sticky' }, top: { lg: 72 }, maxHeight: { xs: 320, lg: '82vh' }, overflow: 'auto', borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
              {pictures.map((photo, index) => (
                <Box key={photo.url} component="a" href={photo.url} target="_blank" rel="noreferrer" sx={{ display: 'block' }}>
                  <Box component="img" src={photo.url} alt={`Page ${index + 1} of the day book`} sx={{ width: '100%', display: 'block' }} />
                </Box>
              ))}
            </Box>
          )}

          <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mb: 1.5 }}>
              <TextField label="Date of the page" type="date" size="small" value={page.date} onChange={set('date')} error={!page.date} InputLabelProps={{ shrink: true }} sx={{ flex: '1 1 150px' }} />
              <TextField label="Opening cash" size="small" value={page.opening} onChange={set('opening')} inputProps={{ inputMode: 'decimal' }} InputLabelProps={{ shrink: true }} sx={{ flex: '1 1 110px' }} />
              <TextField label="Closing cash" size="small" value={page.closing} onChange={set('closing')} inputProps={{ inputMode: 'decimal' }} InputLabelProps={{ shrink: true }} sx={{ flex: '1 1 110px' }} />
            </Stack>

            {closed && <Alert severity="error" sx={{ mb: 1, borderRadius: 2 }}>The day book of {day(page.date)} is already confirmed. Check the date, or reopen that day in Day Book first.</Alert>}
            {!closed && saved?.existing?.entries > 0 && <Alert severity="info" sx={{ mb: 1, borderRadius: 2 }}>{day(page.date)} already has a draft with {saved.existing.entries} entries. You can add to it when you save.</Alert>}
            {openingGap !== 0 && !saved?.existing?.entries && (
              <Alert severity="warning" sx={{ mb: 1, borderRadius: 2 }}>
                The day book of {day(saved.previous.date)} closed with {money(saved.previous.closing_balance)}, but this page opens with {money(amountOf(page.opening))}. Check the opening cash, or whether a day is missing.
              </Alert>
            )}
            {check.known ? (
              <Alert severity={check.difference ? 'error' : 'success'} sx={{ mb: 1, borderRadius: 2 }}>
                {check.difference ? (
                  <>
                    <strong>The cash does not agree: {money(Math.abs(check.difference))} {check.difference > 0 ? 'more' : 'less'} is written.</strong>{' '}
                    By the entries the closing cash is {money(check.expected)}, but {money(amountOf(page.closing))} is written.
                    {suspects.length > 0 && ` Look first at ${suspects.slice(0, 3).map((row) => row.party).join(', ')}.`}
                  </>
                ) : <strong>The cash agrees with the closing balance.</strong>}
              </Alert>
            ) : check.count > 0 && (
              <Alert severity="info" sx={{ mb: 1, borderRadius: 2 }}>
                Enter the opening and the closing cash, so the entries can be checked.{check.expected !== null && ` By the entries the closing cash is ${money(check.expected)}.`}
              </Alert>
            )}
            {(check.incomplete > 0 || check.unsure > 0) && (
              <Alert severity={check.incomplete ? 'error' : 'warning'} sx={{ mb: 1, borderRadius: 2 }}>
                {[check.incomplete && `${check.incomplete} ${check.incomplete === 1 ? 'entry needs' : 'entries need'} a name, an amount, or Received / Paid`,
                  check.unsure && `${check.unsure} ${check.unsure === 1 ? 'was' : 'were'} hard to read, so compare ${check.unsure === 1 ? 'it' : 'them'} with the page`].filter(Boolean).join('. ')}.
              </Alert>
            )}

            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {check.count} entries. Cash received {money(check.cashIn)}, paid {money(check.cashOut)}. Bank received {money(check.bankIn)}, paid {money(check.bankOut)}.
            </Typography>
            <Stack spacing={1}>
              {page.rows.map((row, index) => (
                <EntryRow key={row.id} row={row} number={index + 1} marked={suspectIds.has(row.id)} onChange={(fields) => changeRow(row.id, fields)} onRemove={() => removeRow(row.id)} />
              ))}
            </Stack>
            <Button startIcon={<AddRoundedIcon />} onClick={() => setPage((p) => ({ ...p, rows: [...p.rows, newRow()] }))} sx={{ mt: 1 }}>Add a line</Button>

            <Button variant="contained" size="large" fullWidth color={check.difference ? 'warning' : 'primary'} onClick={() => save()} disabled={!canSave} sx={{ borderRadius: 3, py: 1.5, mt: 2 }}>
              {saving ? 'Saving…' : `Save ${check.count} entries${check.difference ? ' with the difference' : ''}`}
            </Button>
            <Typography variant="caption" color="text.secondary" display="block" align="center" sx={{ mt: 0.5 }}>
              Saves a draft. The ledger changes only when you confirm it in Day Book.
            </Typography>
          </Box>
        </Stack>
      )}

      <Dialog open={Boolean(askDay)} onClose={() => setAskDay(null)} maxWidth="xs" fullWidth>
        <DialogTitle fontWeight={700}>This day is already started</DialogTitle>
        <DialogContent>
          <Typography>{askDay?.message} Add these entries to it, or replace them? When you add, lines that are already there are not taken twice.</Typography>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          <Button onClick={() => setAskDay(null)}>Cancel</Button>
          <Button color="error" onClick={() => save('replace')}>Replace</Button>
          <Button variant="contained" onClick={() => save('add')}>Add to it</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
