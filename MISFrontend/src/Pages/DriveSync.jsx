import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Alert, Autocomplete, Box, Button, Chip, LinearProgress, Link, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import api from '../apiClient';
import { ROUTES } from '../constants/routes';
import { fetchCustomers } from '../services/customerService';
import { errorText } from '../utils/orderNo';

const PAGE = '/api/drive-sync';
const SLOW = { timeout: 120000 };
const KIND = { enquiry: 'Enquiry', order: 'Order' };
const GROUPS = [
  ['ask', 'Needs your answer'],
  ['new', 'New in MIS'],
  ['link', 'Joined to what is already in MIS'],
  ['known', 'In MIS'],
  ['skip', 'Left out'],
];
const filesText = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;

/** Whose work a file is: one already in MIS, a customer, or not work at all. */
function Answer({ item, customers, busy, onChoose }) {
  const [name, setName] = useState(item.customer || item.person || '');
  const typed = name.trim();
  const same = customers.find((c) => c.Customer_name.trim().toLowerCase() === typed.toLowerCase());
  return (
    <Stack spacing={1} sx={{ mt: 1 }} alignItems="flex-start">
      {item.entries.map((e) => <Button key={e.uuid} size="small" variant="outlined" disabled={busy} sx={{ textAlign: 'left' }} onClick={() => onChoose(item, 'entry', e.uuid)}>{e.label}</Button>)}
      {item.suggestions.length > 0 && (
        <Stack direction="row" flexWrap="wrap" gap={1}>
          {item.suggestions.map((s) => <Chip key={s.uuid} label={s.name} variant="outlined" disabled={busy} onClick={() => setName(s.name)} />)}
        </Stack>
      )}
      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center" sx={{ width: '100%' }}>
        <Autocomplete freeSolo size="small" sx={{ flex: '1 1 220px', maxWidth: 380 }} options={[...new Set(customers.map((c) => c.Customer_name))]} inputValue={name} value={null}
          onInputChange={(_, value, reason) => { if (reason !== 'reset' || value) setName(value); }}
          renderInput={(params) => <TextField {...params} label="Customer" />} />
        <Button size="small" variant="contained" disabled={busy || !typed} onClick={() => (same ? onChoose(item, 'customer', same.Customer_uuid) : onChoose(item, 'newCustomer', typed))}>{same || !typed ? 'New work for this customer' : 'Add as new customer'}</Button>
        <Button size="small" color="inherit" disabled={busy} onClick={() => onChoose(item, 'skip')}>Not work, leave out</Button>
      </Stack>
    </Stack>
  );
}
Answer.propTypes = { item: PropTypes.object.isRequired, customers: PropTypes.array.isRequired, busy: PropTypes.bool.isRequired, onChoose: PropTypes.func.isRequired };

function Item({ item, customers, busy, onChoose }) {
  const [open, setOpen] = useState(false);
  const asking = item.action === 'ask' || open;
  return (
    <Box component="li" sx={{ py: 1, borderTop: 1, borderColor: 'divider', listStyle: 'none' }}>
      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
        <Link href={item.link || undefined} target="_blank" rel="noreferrer" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{item.name}</Link>
        {item.action !== 'skip' && <Chip size="small" color={item.kind === 'order' ? 'success' : 'info'} label={`${KIND[item.kind]}${item.number ? ` ${item.number}` : ''}`} />}
        {item.prints > 0 && <Chip size="small" label={`Job · ${filesText(item.prints)}`} />}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {[item.folder, item.files > 1 && filesText(item.files), item.customer && `${item.newCustomer ? 'New customer: ' : ''}${item.customer}`, item.work, item.message].filter(Boolean).join(' · ')}
      </Typography>
      {item.action === 'new' && !open && <Button size="small" disabled={busy} onClick={() => setOpen(true)}>Change</Button>}
      {item.action === 'skip' && item.message.startsWith('Left out') && <Button size="small" disabled={busy} onClick={() => onChoose(item, '')}>Bring back</Button>}
      {asking && <Answer item={item} customers={customers} busy={busy} onChoose={onChoose} />}
    </Box>
  );
}
Item.propTypes = Answer.propTypes;

/** Enquiries, orders and jobs from the files in the office's Google Drive folders. */
export default function DriveSync() {
  const [data, setData] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [links, setLinks] = useState({ daily: '', archive: '' });
  const [changing, setChanging] = useState(false);
  const [clients, setClients] = useState('');

  const read = useCallback(async () => {
    setBusy('Reading the folders…'); setError('');
    try { setData((await api.get(`${PAGE}?read=1`, { ...SLOW, cache: false })).data.result); } catch (e) { setError(errorText(e, 'Google Drive could not be read. Please try again.')); } finally { setBusy(''); }
  }, []);
  useEffect(() => {
    api.get(PAGE, { cache: false }).then(({ data: d }) => { setData((old) => old || d.result); if (d.result.folders) read(); }).catch((e) => setError(errorText(e, 'This page could not be loaded.')));
    fetchCustomers().then(({ data: d }) => setCustomers((d.result || []).filter((c) => c.Customer_name))).catch(() => {});
  }, [read]);

  // The first round runs on the server; show its result when it is done.
  const first = Boolean(data?.on && !data.lastRunAt && !data.error);
  useEffect(() => {
    if (!first) return undefined;
    const timer = setInterval(async () => {
      try { const { data: d } = await api.get(PAGE, { cache: false }); if (d.result.lastRunAt || d.result.error) read(); } catch { /* asked again in a moment */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [first, read]);

  async function send(path, body, doing, message) {
    setBusy(doing); setError('');
    try {
      setData((await api.post(`${PAGE}${path}?read=1`, body, SLOW)).data.result);
      if (message) toast.success(message);
      return true;
    } catch (e) { setError(errorText(e, 'This did not work. Please try again.')); return false; } finally { setBusy(''); }
  }
  const choose = (item, type, value = '') => send('/choose', { id: item.id, type, value }, 'Saving…', data.on ? 'Saved. MIS brings it in within two minutes.' : 'Saved');

  if (!data) return error ? <Alert severity="error" sx={{ m: 2 }}>{error}</Alert> : <LinearProgress />;
  const items = data.items || [];
  const of = (action) => items.filter((i) => i.action === action);
  const ready = of('new').length + of('link').length;
  const locked = Boolean(busy);
  const stopped = !data.on;

  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, maxWidth: 960, mx: 'auto' }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Typography variant="h5" component="h1">Google Drive sync</Typography>
        <Chip color={data.on ? 'success' : 'default'} label={data.on ? 'On' : 'Off'} />
      </Stack>
      <Typography variant="body2">
        A file in 0 Today is an enquiry. In 1 Month, a file in Final is an order, and the files in Printing are its job. Files are never moved or deleted; MIS only puts its number in front of the name, such as E17 or 35.
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {data.error && <Alert severity="warning">{data.error}</Alert>}
      {busy && <Box><LinearProgress /><Typography variant="caption">{busy}</Typography></Box>}
      {first && <Alert severity="info">MIS is bringing in your files. This can take a few minutes.</Alert>}

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
        <Typography variant="subtitle1" component="h2" fontWeight={700}>Folders</Typography>
        {data.folders && <Typography variant="body2">
          <Link href={data.folders.daily.link} target="_blank" rel="noreferrer">{data.folders.daily.name}</Link>{' and '}
          <Link href={data.folders.archive.link} target="_blank" rel="noreferrer">{data.folders.archive.name}</Link>. Days before {data.from.split('-').reverse().join('.')} are not read, and neither are folders made inside 1.New Design to 7.Approval.
        </Typography>}
        {!data.canChange && !data.folders && <Alert severity="info">The super admin chooses the folders.</Alert>}
        {data.canChange && stopped && !data.folders && !changing && <Button sx={{ mt: 1 }} variant="contained" disabled={locked} onClick={async () => { if (!await send('/folders', {}, 'Looking for your folders…', 'Folders found')) setChanging(true); }}>Find 0 Today and 1 Month</Button>}
        {data.canChange && stopped && data.folders && !changing && <Button size="small" disabled={locked} onClick={() => setChanging(true)}>Use other folders</Button>}
        {changing && stopped && (
          <Stack spacing={1.5} sx={{ mt: 1.5 }} alignItems="flex-start">
            <TextField size="small" fullWidth label="Link of 0 Today" value={links.daily} onChange={(e) => setLinks({ ...links, daily: e.target.value })} />
            <TextField size="small" fullWidth label="Link of 1 Month" value={links.archive} onChange={(e) => setLinks({ ...links, archive: e.target.value })} />
            <Button variant="contained" size="small" disabled={locked || !links.daily.trim() || !links.archive.trim()} onClick={async () => { if (await send('/folders', links, 'Checking the folders…', 'Folders saved')) setChanging(false); }}>Save folders</Button>
          </Stack>
        )}
        {data.clients && <Typography variant="body2" sx={{ mt: 1 }}>
          <Link href={data.clients.link} target="_blank" rel="noreferrer">{data.clients.name}</Link>: its customer folders are on the 3 Clients tab of the Design Board. MIS only reads it.
        </Typography>}
        {data.canChange && (!data.clients || changing) && (
          <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center" sx={{ mt: 2 }}>
            <TextField size="small" sx={{ flex: '1 1 220px' }} label="Link of 3 Clients" value={clients} onChange={(e) => setClients(e.target.value)} helperText="Shows your customer folders on the Design Board." />
            <Button variant="contained" size="small" disabled={locked || !clients.trim()} onClick={() => send('/clients', { link: clients }, 'Checking the folder…', '3 Clients saved')}>Save 3 Clients</Button>
          </Stack>
        )}
      </Paper>

      {stopped && data.items && (
        <Alert severity="info">
          The Design Board already shows the files of 0 Today and 1 Month. No enquiry or order is made from them yet. This is what MIS would do. If you still have orders and enquiries to upload, do that first in <Link component={RouterLink} to={ROUTES.EXCEL_UPLOAD}>Excel Upload</Link>; the files then join them. Turn off the automatic design files of the old MIS before you start, or both number the same files.
          {data.testing && <><br />This MIS is still for testing. <Link component={RouterLink} to={ROUTES.GO_LIVE}>Go live</Link> first.</>}
        </Alert>
      )}
      <Stack direction="row" flexWrap="wrap" gap={1}>
        {data.folders && <Button variant="outlined" disabled={locked} onClick={read}>Read again</Button>}
        {data.canChange && stopped && data.items && <Button variant="contained" disabled={locked || data.testing} onClick={() => send('/start', {}, 'Starting…', 'Google Drive sync is on')}>{ready ? `Start and bring in ${ready}` : 'Start the sync'}</Button>}
        {data.canChange && data.on && <Button color="error" variant="outlined" disabled={locked} onClick={() => send('/stop', {}, 'Stopping…', 'Google Drive sync is off')}>Stop the sync</Button>}
      </Stack>

      {data.items && !items.length && <Alert severity="info">No design files were found in these folders.</Alert>}
      {GROUPS.filter(([action]) => of(action).length).map(([action, title]) => (
        <Paper key={action} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
          <Typography variant="subtitle1" component="h2" fontWeight={700} sx={{ mb: 1 }}>{title} ({of(action).length})</Typography>
          <Box component="ul" sx={{ m: 0, p: 0 }}>
            {of(action).map((item) => <Item key={item.id} item={item} customers={customers} busy={locked} onChoose={choose} />)}
          </Box>
        </Paper>
      ))}
    </Stack>
  );
}
