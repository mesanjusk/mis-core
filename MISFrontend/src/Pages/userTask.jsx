import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import { completeUsertask, fetchUsertasks, isOpenTask, isOverdueTask } from '../services/taskService';

const dueDate = (value) => {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
    : '';
};

/**
 * The signed-in user's open tasks. `hideWhenEmpty` is for the Workflow tab,
 * where an empty list should take no room above the board.
 */
export default function UserTask({ hideWhenEmpty = false }) {
  const { userName } = useAuth();
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');

  const load = useCallback(async () => {
    try {
      const all = await fetchUsertasks();
      setTasks(all
        .filter((task) => task.User === userName && isOpenTask(task))
        .sort((a, b) => new Date(a.Deadline || 0) - new Date(b.Deadline || 0)));
      setError('');
    } catch {
      setTasks([]);
      setError('Could not load your tasks.');
    }
  }, [userName]);

  useEffect(() => { void load(); }, [load]);

  const markDone = async (task) => {
    setSaving(task._id);
    try {
      await completeUsertask(task._id);
      await load();
    } catch {
      setError('Could not mark the task done.');
    } finally {
      setSaving('');
    }
  };

  if (hideWhenEmpty && !error && !tasks?.length) return null;
  return (
    <Stack spacing={1} sx={{ p: { xs: 0.75, md: 1 } }}>
      <Typography component="h2" variant="subtitle2" fontWeight={800}>My tasks</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {!tasks && <LinearProgress aria-label="Loading your tasks" />}
      {tasks && !tasks.length && !error && (
        <Typography variant="body2" color="text.secondary">No pending tasks.</Typography>
      )}
      {(tasks || []).map((task) => (
        <Paper key={task._id} variant="outlined" sx={{ p: 1 }}>
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
            <Stack sx={{ minWidth: 0 }}>
              <Typography variant="body2" fontWeight={700}>{task.Usertask_name}</Typography>
              <Typography variant="caption" color={isOverdueTask(task) ? 'error' : 'text.secondary'}>
                {[dueDate(task.Deadline) && `Due ${dueDate(task.Deadline)}`, task.Remark].filter(Boolean).join(' · ')}
              </Typography>
            </Stack>
            <Button size="small" variant="outlined" disabled={saving === task._id} onClick={() => markDone(task)}>Done</Button>
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

UserTask.propTypes = { hideWhenEmpty: PropTypes.bool };
