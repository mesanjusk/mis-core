import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, Paper, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import api from '../apiClient.js';
import { errorText, shortDate } from '../utils/orderNo';

const LABEL = { approved: ['Approved', 'success'], rejected: ['Rejected', 'error'], failed: ['Could not be applied', 'warning'], applying: ['Being applied', 'default'] };

/** Edits by admins wait here until the super admin approves them. */
export default function Approvals() {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/api/approvals', { params: { status }, cache: false });
      setRows(data.result); setSettings(data.settings); setError('');
    } catch (e) { setError(errorText(e, 'The list could not be loaded.')); }
  }, [status]);
  useEffect(() => { load(); }, [load]);

  async function run(path, body, message) {
    setBusy(true);
    try { await api.post(`/api/approvals/${path}`, body); toast.success(message); } catch (e) { toast.error(errorText(e, 'This did not work. Please try again.')); }
    await load();
    setBusy(false);
  }

  if (error) return <Alert severity="error" sx={{ m: 2 }} action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!rows || !settings) return <LinearProgress />;
  const isSuper = settings.level === 'super';
  const pick = (id, on) => {
    const next = settings.admins.filter((a) => (a.id === id ? on : a.super && settings.chosen)).map((a) => a.id);
    run('settings', { superAdmins: next }, 'Saved');
  };

  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, maxWidth: 960, mx: 'auto' }}>
      <Typography variant="h5" component="h1">Approvals</Typography>
      <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
        {!settings.chosen && settings.on && <Alert severity="warning" sx={{ mb: 1 }}>No super admin is chosen yet, so admins&apos; edits are saved at once. Tick the super admin below to start approvals.</Alert>}
        <Typography variant="body2">Only admins can edit or delete. Their edits are saved after a super admin approves them. A super admin&apos;s own edits are saved at once.</Typography>
        <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" columnGap={1} sx={{ mt: 0.5 }}>
          <Typography variant="body2" fontWeight={700}>Super admin:</Typography>
          {settings.admins.map((a) => <FormControlLabel key={a.id} label={a.name} control={<Checkbox size="small" disabled={!isSuper || a.fixed || busy} checked={settings.chosen && a.super} onChange={(e) => pick(a.id, e.target.checked)} />} />)}
        </Stack>
        {isSuper && <FormControlLabel label="Use this rule" control={<Switch size="small" checked={settings.on} disabled={busy} onChange={(e) => run('settings', { on: e.target.checked }, 'Saved')} />} />}
      </Paper>
      <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, v) => { if (v) { setRows(null); setStatus(v); } }}>
        <ToggleButton value="pending" sx={{ textTransform: 'none' }}>Waiting</ToggleButton>
        <ToggleButton value="done" sx={{ textTransform: 'none' }}>Decided</ToggleButton>
      </ToggleButtonGroup>
      {!rows.length && <Typography color="text.secondary">{status === 'pending' ? 'Nothing is waiting.' : 'Nothing decided yet.'}</Typography>}
      {rows.map((r) => {
        const chip = LABEL[r.status];
        return (
          <Paper key={r._id} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
            <Stack direction="row" useFlexGap flexWrap="wrap" justifyContent="space-between" gap={1}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2">{r.what}{r.name ? `: ${r.name}` : ''}</Typography>
                <Typography variant="caption" color="text.secondary">Asked by {r.askedBy} on {shortDate(r.createdAt)}{r.decidedBy ? ` · ${r.decidedBy}` : ''}{r.note ? ` · ${r.note}` : ''}</Typography>
              </Box>
              {chip && <Chip size="small" variant="outlined" label={chip[0]} color={chip[1]} />}
              {isSuper && r.status === 'pending' && <Stack direction="row" gap={1} alignItems="flex-start">
                <Button size="small" variant="contained" disabled={busy} onClick={() => run(`${r._id}/approve`, {}, 'Approved and saved')}>Approve</Button>
                <Button size="small" variant="outlined" color="error" disabled={busy} onClick={() => run(`${r._id}/reject`, {}, 'Rejected')}>Reject</Button>
              </Stack>}
            </Stack>
            {r.changes.map((c) => (
              <Typography key={c.field} variant="body2" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
                <b>{c.field}:</b> {c.from && <><Box component="s" sx={{ color: 'text.secondary' }}>{c.from}</Box> → </>}{c.to || '(empty)'}
              </Typography>
            ))}
          </Paper>
        );
      })}
    </Stack>
  );
}
