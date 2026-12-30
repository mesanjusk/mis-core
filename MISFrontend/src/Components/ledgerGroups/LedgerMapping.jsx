import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Alert, Autocomplete, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { applyLedgerMapping, assignLedgerGroup, fetchLedgerMapping } from '../../services/ledgerGroupService';
import { errorText } from '../../utils/orderNo';

const STATUS = { mapped: ['Certain', 'success'], ambiguous: ['Choose', 'warning'], conflict: ['Type does not fit', 'error'], unmapped: ['Unknown', 'default'] };
const PAGE = 50;

/** Ledgers that have no group yet: the certain ones in one step, the others one by one. */
export default function LedgerMapping({ rows, canEdit, onClose, onDone }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState({});
  const [busy, setBusy] = useState('');
  const [shown, setShown] = useState(PAGE);
  const load = useCallback(async () => {
    setError('');
    try { setPlan((await fetchLedgerMapping()).data.result); } catch (e) { setError(errorText(e, 'The ledgers could not be loaded.')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(key, work, message) {
    setBusy(key);
    try { await work(); toast.success(message); onDone(); await load(); } catch (e) { if (!e?.response?.data?.pendingApproval) toast.error(errorText(e, 'This did not work. Please try again.')); }
    setBusy('');
  }
  const active = rows.filter((r) => r.is_active);

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>Ledgers without a group</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>}
        {!plan && !error && <LinearProgress />}
        {plan && !plan.rows.length && <Alert severity="success">Every ledger has a group.</Alert>}
        {plan && plan.rows.length > 0 && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">Older ledgers from before ledger groups. Nothing is changed until you say so; entries and balances stay as they are.</Typography>
            {plan.summary.mapped > 0 && canEdit && (
              <Alert severity="info" action={<Button size="small" disabled={Boolean(busy)} onClick={() => run('all', applyLedgerMapping, 'The certain ledgers have their group now')}>Save all {plan.summary.mapped}</Button>}>
                {plan.summary.mapped === 1 ? 'For 1 ledger the group is certain.' : `For ${plan.summary.mapped} ledgers the group is certain.`}
              </Alert>
            )}
            {plan.rows.slice(0, shown).map((r) => {
              const pick = chosen[r.ledger_id] === undefined ? (r.status === 'mapped' ? r.suggestions[0].id : '') : chosen[r.ledger_id];
              const first = new Set(r.suggestions.map((s) => s.id));
              return (
                <Paper key={r.ledger_id} variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems={{ sm: 'center' }}>
                    <Stack sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                      <Stack direction="row" gap={1} alignItems="center"><Typography variant="subtitle2">{r.ledger_name}</Typography><Chip size="small" variant="outlined" label={STATUS[r.status][0]} color={STATUS[r.status][1]} /></Stack>
                      <Typography variant="caption" color="text.secondary">{[r.account_type, r.old_group && `was in ${r.old_group}`, r.reason].filter(Boolean).join(' · ')}</Typography>
                    </Stack>
                    {canEdit && (
                      <>
                        <Autocomplete size="small" sx={{ width: { xs: '100%', sm: 320 } }} options={[...active.filter((g) => first.has(g.id)), ...active.filter((g) => !first.has(g.id))]}
                          value={active.find((g) => g.id === pick) || null} onChange={(_, g) => setChosen((c) => ({ ...c, [r.ledger_id]: g?.id || '' }))}
                          getOptionLabel={(g) => g.path} isOptionEqualToValue={(a, b) => a.id === b.id} renderInput={(params) => <TextField {...params} label={`Group of ${r.ledger_name}`} />} />
                        <Button variant="outlined" disabled={!pick || Boolean(busy)} onClick={() => run(r.ledger_id, () => assignLedgerGroup(r.ledger_id, pick), 'Saved')}>Save</Button>
                      </>
                    )}
                  </Stack>
                </Paper>
              );
            })}
            {plan.rows.length > shown && <Button onClick={() => setShown((n) => n + PAGE)}>Show more ({plan.rows.length - shown})</Button>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
LedgerMapping.propTypes = { rows: PropTypes.array.isRequired, canEdit: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired, onDone: PropTypes.func.isRequired };
