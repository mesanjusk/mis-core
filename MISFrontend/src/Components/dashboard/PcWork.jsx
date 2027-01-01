import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import toast from 'react-hot-toast';

import DayWork from '../DayWork';
import { fetchPcWork } from '../../services/attendanceService';
import { completeUsertask } from '../../services/taskService';
import { useReloadOnChange } from '../../hooks/useReloadOnChange';

const DAY = { '': ['Not started', 'default'], In: ['Day started', 'success'], 'Lunch In': ['Day started', 'success'], 'Lunch Out': ['At lunch', 'warning'], Out: ['Day ended', 'default'] };
const idOf = (item) => item.id.slice(item.kind.length + 1).split('@')[0];

/** On an office PC: the work of the people who sit at it. */
export default function PcWork() {
  const navigate = useNavigate();
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setPeople((await fetchPcWork()).data.result); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useReloadOnChange(load);

  const finish = async (item) => {
    setBusy(true);
    try { await completeUsertask(idOf(item)); await load(); } catch { toast.error('This was not saved. Please try again.'); } finally { setBusy(false); }
  };
  const action = (item) => {
    if (item.kind === 'order') return <Button size="small" onClick={() => navigate(`/orderUpdate/${idOf(item)}`)}>Open</Button>;
    if (item.kind === 'task') return <Button size="small" color="success" disabled={busy} onClick={() => finish(item)}>Complete</Button>;
    return null;
  };

  if (failed && !people) return <Alert severity="warning" action={<Button size="small" onClick={load}>Try again</Button>}>The work of this PC could not be loaded.</Alert>;
  if (!people) return null;
  if (!people.length) return <Alert severity="info">Nobody is set for this PC yet. The admin chooses them in Office PCs.</Alert>;
  return (
    <Stack direction="row" flexWrap="wrap" gap={1.5} role="region" aria-label="Work on this PC">
      {people.map((person) => {
        const [label, color] = DAY[person.day] || DAY[''];
        return (
          <Paper key={person.uuid} variant="outlined" sx={{ p: 1.5, flex: '1 1 300px', minWidth: 0, maxHeight: 360, overflowY: 'auto', borderRadius: 2 }}>
            <Stack direction="row" alignItems="center" gap={1} mb={0.5}>
              <Typography fontWeight={800} noWrap sx={{ flex: 1 }}>{person.name} ({person.work.length})</Typography>
              <Chip size="small" label={label} color={color} />
            </Stack>
            {person.work.length ? <DayWork work={person.work} action={action} /> : <Typography variant="body2" color="text.secondary">No pending work.</Typography>}
          </Paper>
        );
      })}
    </Stack>
  );
}
