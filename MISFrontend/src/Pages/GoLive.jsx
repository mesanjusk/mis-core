import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Link, Paper, Stack, TextField, Typography } from '@mui/material';
import api from '../apiClient.js';
import { ROUTES } from '../constants/routes';
import { errorText, shortDate } from '../utils/orderNo';
import { startGoogleDriveConnect } from '../utils/googleDriveConnect';

const PAGE = '/api/go-live';

function Step({ title, state, ok, children }) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{ mb: 0.5 }}>
        <Typography variant="subtitle1" component="h2" fontWeight={700}>{title}</Typography>
        <Chip size="small" variant="outlined" label={state} color={ok ? 'success' : 'default'} />
      </Stack>
      <Stack spacing={1} alignItems="flex-start">{children}</Stack>
    </Paper>
  );
}

/** Try the new MIS with test data, then remove it all and go live. */
export default function GoLive() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [numbers, setNumbers] = useState('');
  const [asking, setAsking] = useState(false);
  const [keep, setKeep] = useState({ keepCustomers: true, keepItems: true });
  const [tests, setTests] = useState([]);
  const [word, setWord] = useState('');

  const show = useCallback((result) => { setData(result); setNumbers(result.whatsapp.numbers.join(', ')); setError(''); }, []);
  const load = useCallback(async () => {
    try { show((await api.get(PAGE, { cache: false })).data.result); } catch (e) { setError(errorText(e, 'This page could not be loaded.')); }
  }, [show]);
  useEffect(() => { load(); }, [load]);

  // The server starts again and clears the test data; ask until it is done.
  const waiting = Boolean(data?.goingLive);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(async () => {
      try {
        const { data: answer } = await api.get(PAGE, { cache: false });
        if (!answer.result.goingLive) show(answer.result);
      } catch { /* still starting */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, show]);

  async function run(name, path, body, message) {
    setBusy(name);
    try {
      show((await api.post(`${PAGE}${path}`, body || {}, { timeout: 120000 })).data.result);
      toast.success(message);
      return true;
    } catch (e) {
      toast.error(errorText(e, 'This did not work. Please try again.'));
      return false;
    } finally { setBusy(''); }
  }

  if (error && !data) return <Alert severity="error" sx={{ m: 2 }} action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!data) return <LinearProgress />;
  if (waiting) return <Box sx={{ p: 2, maxWidth: 640, mx: 'auto' }}><LinearProgress sx={{ mb: 2 }} /><Typography>Removing the test data and starting MIS again. This takes about two minutes. Please keep this page open.</Typography></Box>;

  const { testing, drive, whatsapp, sample, counts, websiteOrders } = data;
  const locked = !data.canChange || Boolean(busy);
  const connect = async () => { if (!await startGoogleDriveConnect(window.location.href)) toast.error('Google Drive could not be opened. Please try again.'); };
  const tick = (id, on) => setTests((list) => (on ? [...list, id] : list.filter((x) => x !== id)));

  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, maxWidth: 820, mx: 'auto' }}>
      <Typography variant="h5" component="h1">Test and go live</Typography>
      {data.error && <Alert severity="error">{data.error}</Alert>}
      {!data.canChange && <Alert severity="info">Only the super admin can change this page.</Alert>}
      <Alert severity={testing ? 'warning' : 'success'}>
        {testing ? 'This MIS is for testing. The old MIS is not touched. Everything here can be removed with one button when you go live.' : `This MIS is live${data.liveAt ? ` since ${shortDate(data.liveAt)}` : ''}. Test mode is over.`}
      </Alert>

      {testing && <Step title="1. Test data" state={sample ? 'Added' : 'Not added'} ok={sample}>
        <Typography variant="body2">5 customers, 3 vendors, 3 items with photos, 2 enquiries and 3 orders. Every name starts with TEST. The 3 items also show on sanjusk.in, marked TEST.</Typography>
        {sample
          ? <Button size="small" variant="outlined" color="error" disabled={locked} onClick={() => run('samples', '/samples/remove', null, 'Test data removed')}>Remove test data</Button>
          : <Button size="small" variant="contained" disabled={locked} onClick={() => run('samples', '/samples', null, 'Test data added')}>{busy === 'samples' ? 'Adding…' : 'Add test data'}</Button>}
      </Step>}

      <Step title="2. Google Drive" state={drive.on ? 'On' : drive.connected ? 'Connected' : 'Not connected'} ok={drive.on}>
        <Typography variant="body2">This MIS makes its own folder, “MIS New”. Your own 0 Today and 1 Month folders are chosen in <Link component={RouterLink} to={ROUTES.DRIVE_SYNC}>Google Drive sync</Link>; after going live the Design Board shows the files of 0 Today.</Typography>
        {!drive.configured && <Alert severity="warning">The Google sign-in keys are missing on the server.</Alert>}
        {drive.configured && !drive.connected && <>
          <Typography variant="body2">Add this address once in Google Cloud Console, under your OAuth client → Authorized redirect URIs. Then connect.</Typography>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} alignItems="center">
            <Box component="code" sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>{drive.redirect}</Box>
            <Button size="small" onClick={() => navigator.clipboard.writeText(drive.redirect).then(() => toast.success('Copied'), () => toast.error('Please copy it by hand.'))}>Copy</Button>
          </Stack>
          <Button size="small" variant="contained" disabled={locked} onClick={connect}>Connect Google Drive</Button>
        </>}
        {drive.connected && <>
          {drive.account && <Typography variant="body2">Account: {drive.account}</Typography>}
          {(!drive.on || !drive.blankFile) && <Button size="small" variant="contained" disabled={locked} onClick={() => run('drive', '/drive', null, 'Google Drive is ready')}>{busy === 'drive' ? 'Making the folders…' : drive.on ? 'Check again' : 'Make the folders'}</Button>}
          {drive.on && !drive.blankFile && <Alert severity="warning">Put your blank CorelDRAW file (.cdr) in the folder “Blank design file”, then press Check again.</Alert>}
          {drive.folder && <Link href={drive.folder} target="_blank" rel="noreferrer" variant="body2">Open the folder</Link>}
        </>}
      </Step>

      <Step title="3. WhatsApp" state={!testing && whatsapp.key ? 'On' : whatsapp.on && whatsapp.key ? 'On for test numbers' : whatsapp.key ? 'Number connected' : 'No number yet'} ok={whatsapp.key && (whatsapp.on || !testing)}>
        <Typography variant="body2">{whatsapp.key ? 'The WhatsApp number of this MIS is connected.' : 'Connect the new WhatsApp number of this MIS with its own key, not the key of the old MIS.'}</Typography>
        <Button size="small" variant={whatsapp.key ? 'text' : 'outlined'} onClick={() => navigate(ROUTES.ADMIN_API)}>{whatsapp.key ? 'WhatsApp settings' : 'Add the key'}</Button>
        {testing && <>
          <TextField size="small" fullWidth label="Test numbers" placeholder="9876543210, 9876543211" value={numbers} disabled={locked} onChange={(e) => setNumbers(e.target.value)} helperText="While testing, messages go only to these numbers. Customers get nothing." />
          <Stack direction="row" gap={1}>
            <Button size="small" variant="contained" disabled={locked || !numbers.trim()} onClick={() => run('whatsapp', '/whatsapp', { on: true, numbers }, 'WhatsApp is on for the test numbers')}>{whatsapp.on ? 'Save numbers' : 'Turn on'}</Button>
            {whatsapp.on && <Button size="small" variant="outlined" disabled={locked} onClick={() => run('whatsapp', '/whatsapp', { on: false, numbers }, 'WhatsApp is off')}>Turn off</Button>}
          </Stack>
        </>}
      </Step>

      <Step title="4. sanjusk.in" state="On" ok>
        <Typography variant="body2">Items, prices and photos of this MIS show on the website. Website orders arrive here within a minute as enquiries.</Typography>
      </Step>

      {testing && <Step title="5. Go live" state="On 1 January">
        <Typography variant="body2">Removes the test data and all enquiries, orders, jobs, bills, payments and attendance entered so far. Numbers start from 1 again. WhatsApp then goes to all customers.</Typography>
        <Button size="small" variant="contained" color="error" disabled={locked} onClick={() => { setWord(''); setAsking(true); }}>Remove test data and go live</Button>
      </Step>}

      <Dialog open={asking} onClose={() => setAsking(false)} fullWidth maxWidth="sm">
        <DialogTitle>Go live?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <Alert severity="warning">All {counts.orders} orders and enquiries, and every bill and payment in this MIS, will be deleted. This cannot be undone. Logins and settings stay.</Alert>
            <Box>
              <FormControlLabel label="Keep the customers I added, with opening balances" control={<Checkbox size="small" checked={keep.keepCustomers} onChange={(e) => setKeep({ ...keep, keepCustomers: e.target.checked })} />} />
              <FormControlLabel label="Keep the items, prices, photos and vendors I added" control={<Checkbox size="small" checked={keep.keepItems} onChange={(e) => setKeep({ ...keep, keepItems: e.target.checked })} />} />
            </Box>
            {websiteOrders.length > 0 && <Box>
              <Typography variant="body2" fontWeight={700}>Tick the website orders that were only tests. The others stay and come in as new enquiries.</Typography>
              <Box sx={{ maxHeight: 200, overflow: 'auto' }}>
                {websiteOrders.map((o) => <Box key={o.orderUuid}><FormControlLabel label={`${o.number || 'Order'} · ${o.name || 'No name'} · ${shortDate(o.date)}`} control={<Checkbox size="small" checked={tests.includes(o.orderUuid)} onChange={(e) => tick(o.orderUuid, e.target.checked)} />} /></Box>)}
              </Box>
            </Box>}
            <TextField size="small" label="Type GO LIVE" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)}>Not now</Button>
          <Button variant="contained" color="error" disabled={locked || word.trim().toUpperCase() !== 'GO LIVE'} onClick={async () => { if (await run('live', '', { ...keep, testWebsiteOrders: tests, word }, 'Going live')) setAsking(false); }}>Go live</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
