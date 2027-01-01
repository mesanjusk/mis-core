import { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Stack, Typography,
} from '@mui/material';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : '');
const amount = (row) => Number(row.credit > 0 ? row.credit : row.debit);
// Chosen by a person, or matched with the day book. A suggestion is ticked by hand.
const isSure = (row) => !row.auto_suggested || Boolean(row.matched_diary_entry_uuid);

/** The rows that have an account, in one list: tick, and post them together. */
export default function PostReadyRows({ rows, bankName, needsBank, onPost, onClose }) {
  const [list] = useState(rows);
  const [ticked, setTicked] = useState(() => new Set(rows.filter(isSure).map((row) => row.entry_uuid)));
  const [done, setDone] = useState(null);
  const [failed, setFailed] = useState(null);

  const chosen = list.filter((row) => ticked.has(row.entry_uuid));
  const total = (direction) => chosen.filter((row) => row.direction === direction).reduce((sum, row) => sum + Math.round(amount(row) * 100), 0) / 100;
  const toggle = (id) => setTicked((now) => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const busy = done !== null && failed === null;
  const post = async () => {
    setDone(0);
    setFailed(await onPost(chosen, setDone));
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle fontWeight={700}>{failed ? 'Posted' : 'Check and post'}</DialogTitle>
      <DialogContent dividers>
        {failed ? (
          <>
            <Alert severity={failed.length ? 'warning' : 'success'}>
              {chosen.length - failed.length} of {chosen.length} {chosen.length === 1 ? 'row is' : 'rows are'} in the ledger now.
              {failed.length > 0 && ' These were not posted:'}
            </Alert>
            {failed.map(({ row, message }) => (
              <Typography key={row.entry_uuid} variant="body2" sx={{ mt: 1 }}>{day(row.txn_date)}, {money(amount(row))}, {row.account_assigned || row.matched_party}: {message}</Typography>
            ))}
          </>
        ) : (
          <>
            {needsBank && <Alert severity="warning" sx={{ mb: 1 }}>First choose &quot;Statement posts to bank ledger&quot; at the top of the statement.</Alert>}
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {bankName ? `Bank: ${bankName}. ` : ''}Suggested accounts are not ticked. Tick each one that is right.
            </Typography>
            <Stack spacing={0.5}>
              {list.map((row) => (
                <Box key={row.entry_uuid} component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.5, borderRadius: 2, border: '1px solid', borderColor: 'divider', bgcolor: isSure(row) ? 'background.paper' : 'warning.50', cursor: 'pointer' }}>
                  <Checkbox size="small" checked={ticked.has(row.entry_uuid)} onChange={() => toggle(row.entry_uuid)} disabled={busy} inputProps={{ 'aria-label': `${row.account_assigned || row.matched_party} ${money(amount(row))}` }} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700}>{row.account_assigned || row.matched_party}</Typography>
                    <Typography variant="caption" color="text.secondary" component="div" noWrap title={row.description}>{day(row.txn_date)} · {row.description}</Typography>
                    {!isSure(row) && <Typography variant="caption" color="warning.dark">{row.suggestion_source || 'Suggestion'}</Typography>}
                  </Box>
                  <Typography variant="body2" fontWeight={700} color={row.direction === 'in' ? 'success.dark' : 'error.dark'} sx={{ whiteSpace: 'nowrap' }}>
                    {row.direction === 'in' ? '+' : '−'} {money(amount(row))}
                  </Typography>
                </Box>
              ))}
            </Stack>
            {busy && <LinearProgress variant="determinate" value={(done / chosen.length) * 100} sx={{ mt: 2 }} />}
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {failed ? <Button variant="contained" onClick={onClose}>Close</Button> : (
          <>
            <Typography variant="body2" sx={{ flex: 1, pl: 1 }}>Received {money(total('in'))}, paid {money(total('out'))}</Typography>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="contained" color="success" onClick={post} disabled={busy || needsBank || !chosen.length}>
              {busy ? `Posting ${done} of ${chosen.length}…` : `Post ${chosen.length} ${chosen.length === 1 ? 'row' : 'rows'}`}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
