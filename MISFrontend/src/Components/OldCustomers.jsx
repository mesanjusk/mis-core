import { useState } from 'react';
import { Alert, Box, Button, Chip, LinearProgress, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import toast from 'react-hot-toast';
import api from '../apiClient';
import { errorText } from '../utils/orderNo';

const LABEL = { new: 'will be added', update: 'will be updated', saved: 'saved', skip: 'already here', error: 'not saved' };
const COLOR = { new: 'info', update: 'info', saved: 'success', skip: 'default', error: 'error' };
const ORDER = ['error', 'new', 'update', 'saved', 'skip'];
const SHOWN = 300;
const count = (rows, test) => rows.filter(test).length;

/** Brings the customers and vendors of the old MIS here, each under its ledger group. */
export default function OldCustomers() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(save) {
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/api/excel-upload/old-customers', { save }, { timeout: 120000 });
      setResult(data.result);
      if (save) toast.success('The old customers are in this MIS');
    } catch (e) { setError(errorText(e, 'This did not work. Please try again.')); } finally { setBusy(false); }
  }

  const rows = result?.rows || [];
  const ready = count(rows, (r) => r.status === 'new' || r.status === 'update');
  const groups = [...new Set(rows.map((r) => r.group))].map((g) => [g, count(rows, (r) => r.group === g)]);
  return (
    <Paper variant="outlined" component="section" sx={{ p: 2, borderRadius: 3, mb: 2 }}>
      <Typography variant="subtitle1" component="h2" fontWeight={700}>Customers of the old MIS</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Customers go under Sundry Debtors, vendors under Sundry Creditors, and your own cash and bank accounts under theirs. Balances are not brought. The old MIS is not changed.
      </Typography>
      <Stack spacing={1.5} alignItems="flex-start">
        <Stack direction="row" flexWrap="wrap" gap={1}>
          <Button variant="outlined" disabled={busy} onClick={() => run(false)}>Show the old customers</Button>
          {ready > 0 && <Button variant="contained" disabled={busy} onClick={() => run(true)}>Bring {ready} into this MIS</Button>}
        </Stack>
        {busy && <LinearProgress sx={{ width: '100%' }} />}
        {error && <Alert severity="error">{error}</Alert>}
        {result && <>
          <Stack direction="row" flexWrap="wrap" gap={1}>
            {ORDER.filter((s) => rows.some((r) => r.status === s)).map((s) => <Chip key={s} size="small" color={COLOR[s]} label={`${count(rows, (r) => r.status === s)} ${LABEL[s]}`} />)}
            {groups.map(([g, n]) => <Chip key={g} size="small" variant="outlined" label={`${g}: ${n}`} />)}
          </Stack>
          <Box sx={{ width: '100%' }}>
            <TableContainer sx={{ maxHeight: 360 }}>
              <Table size="small" stickyHeader>
                <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Ledger group</TableCell><TableCell>Result</TableCell></TableRow></TableHead>
                <TableBody>
                  {[...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).slice(0, SHOWN).map((r) => (
                    <TableRow key={r.name}><TableCell>{r.name}</TableCell><TableCell>{r.group}</TableCell><TableCell>{[LABEL[r.status], r.status !== 'skip' && r.message].filter(Boolean).join(': ')}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {rows.length > SHOWN && <Typography variant="caption" color="text.secondary">Showing {SHOWN} of {rows.length} names.</Typography>}
          </Box>
        </>}
      </Stack>
    </Paper>
  );
}
