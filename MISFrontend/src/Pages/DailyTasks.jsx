import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Autocomplete, Button, LinearProgress, Paper, Stack, TextField, Typography } from '@mui/material';

import { listPath } from '../constants/routes';
import axios from '../apiClient.js';
import { fetchUsers, setFixedTasks } from '../services/userService';

/** The fixed work each person does every day; they tick it off when they end the day. */
export default function DailyTasks() {
  const [staff, setStaff] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [users, list] = await Promise.all([fetchUsers(), axios.get('/api/masters/fixed-tasks', { cache: false })]);
    setTasks(list.data.result.rows.map((row) => row.name));
    setStaff(users.data.result.filter((user) => !user.Office_pc).sort((a, b) => a.User_name.localeCompare(b.User_name)));
  }, []);
  const failed = (err) => setError(err?.response?.data?.message || 'No connection to the MIS. Please try again.');
  useEffect(() => { load().catch(failed); }, [load]);

  const save = async (user, names) => {
    setSaving(user.User_uuid);
    setError('');
    try {
      await setFixedTasks(user.User_uuid, names);
      setStaff((old) => old.map((u) => (u.User_uuid === user.User_uuid ? { ...u, Fixed_tasks: names } : u)));
    } catch (err) { failed(err); } finally { setSaving(''); }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 720, mx: 'auto', p: 2 }}>
      <Typography variant="h6" fontWeight={800}>Daily Tasks</Typography>
      <Typography variant="body2" color="text.secondary">
        Choose the fixed work of each person. It shows on their phone every day after “Start day”, and they must mark it before “End day”.
      </Typography>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <Button component={Link} to={listPath('fixed-tasks')} variant="outlined" size="small">Edit the list of daily tasks</Button>
        <Button component={Link} to={listPath('pending-reasons')} variant="outlined" size="small">Edit the pending reasons</Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {!staff && !error && <LinearProgress />}
      {staff && !tasks.length && <Alert severity="info">There are no daily tasks yet. First add them with “Edit the list of daily tasks”.</Alert>}
      {staff?.map((user) => (
        <Paper key={user.User_uuid} variant="outlined" sx={{ p: 2 }}>
          <Autocomplete multiple size="small" disableCloseOnSelect options={tasks} value={user.Fixed_tasks || []} disabled={saving === user.User_uuid || !tasks.length}
            onChange={(_, names) => save(user, names)} renderInput={(props) => <TextField {...props} label={user.User_name} />} />
        </Paper>
      ))}
    </Stack>
  );
}
