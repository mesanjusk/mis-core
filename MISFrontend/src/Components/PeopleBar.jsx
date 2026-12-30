import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, ButtonBase, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useAuth } from '../context/AuthContext';
import { ADMIN_ROLES, isRoleAllowed, normalizeRoleKey } from '../constants/roles';
import { fetchPendingTasksOverview } from '../services/orderService';
import { fetchUsertasks, isOpenTask, isOverdueTask } from '../services/taskService';
import { fetchUsers } from '../services/userService';
import { useReloadOnChange } from '../hooks/useReloadOnChange';
import { shortDate } from '../utils/orderNo';
import PendingOrders from './orders/PendingOrders';
import Popup from './Popup';

const key = (name) => String(name || '').trim().toLowerCase();

/**
 * One entry per user with the orders and tasks pending with them, busiest
 * first, then whoever else holds orders: nobody, the customer or a vendor.
 */
export function pendingByPerson(users, byUser, tasks) {
  const people = new Map(users.filter((u) => u.User_name).map((u) => [key(u.User_name), { name: u.User_name, user: true, orders: [], tasks: [] }]));
  for (const group of byUser) {
    if (!people.has(key(group.userName))) people.set(key(group.userName), { name: group.userName, user: false, orders: [], tasks: [] });
    people.get(key(group.userName)).orders.push(...group.tasks);
  }
  for (const task of tasks) people.get(key(task.User))?.tasks.push(task);
  return [...people.values()]
    .map((p) => ({ ...p, count: p.orders.length + p.tasks.length, late: p.orders.filter((o) => o.overdue).length + p.tasks.filter(isOverdueTask).length }))
    .sort((a, b) => Number(b.user) - Number(a.user) || b.count - a.count || a.name.localeCompare(b.name));
}

function PersonCard({ person, onClick }) {
  const { name, count, late } = person;
  return (
    <ButtonBase onClick={onClick} aria-label={`${name}: ${count} pending${late ? `, ${late} late` : ''}`} title={late ? `${late} late` : undefined}
      sx={(t) => ({
        flex: { xs: '0 0 auto', md: '1 0 84px' }, flexDirection: 'column', minWidth: { xs: 76, md: 'max-content' }, maxWidth: { xs: 132, md: 190 }, height: 42, px: 1.25, borderRadius: 2, border: '1px solid',
        borderColor: count ? alpha(t.palette.primary.main, 0.45) : 'divider',
        bgcolor: count ? alpha(t.palette.primary.main, 0.08) : 'background.default',
        color: count ? 'primary.dark' : 'text.secondary',
        '&:hover': { borderColor: 'primary.main' },
      })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, maxWidth: '100%' }}>
        <Box sx={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, bgcolor: late ? 'error.main' : count ? 'primary.main' : 'text.disabled' }} />
        <Typography noWrap sx={{ maxWidth: 130, fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, lineHeight: 1.3 }}>{name}</Typography>
      </Box>
      <Typography sx={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1.15 }}>{count}</Typography>
    </ButtonBase>
  );
}
PersonCard.propTypes = { person: PropTypes.object.isRequired, onClick: PropTypes.func.isRequired };

/** Everyone's pending work, as small cards in the top bar. A card opens the list. */
export default function PeopleBar() {
  const navigate = useNavigate();
  const { userName, userGroup } = useAuth();
  const isAdmin = isRoleAllowed(ADMIN_ROLES, normalizeRoleKey(userGroup || ''));
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState('');

  const load = useCallback(async () => {
    try {
      const [users, overview, tasks] = await Promise.all([fetchUsers(), fetchPendingTasksOverview(), fetchUsertasks()]);
      // Orders are open to everyone, as on the board; other people's own tasks only to admins.
      const open = tasks.filter((task) => isOpenTask(task) && (isAdmin || key(task.User) === key(userName)));
      setPeople(pendingByPerson(users.data?.result || [], overview.data?.byUser || [], open));
      setFailed(false);
    } catch { setFailed(true); }
  }, [isAdmin, userName]);
  useEffect(() => { if (userName) void load(); }, [load, userName]);
  useReloadOnChange(load, Boolean(userName));

  const person = useMemo(() => people?.find((p) => p.name === shown), [people, shown]);
  const users = (people || []).filter((p) => p.user);
  const others = (people || []).filter((p) => !p.user && p.count);
  const card = (p) => <PersonCard key={p.name} person={p} onClick={() => setShown(p.name)} />;

  if (!people) return failed ? <Button size="small" onClick={load}>Load pending work</Button> : null;
  return (
    <>
      <Box role="group" aria-label="Pending work of each person" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, overflowX: 'auto', minWidth: 0, py: 0.5, scrollbarWidth: 'thin' }}>
        {users.map(card)}
        {others.length > 0 && <Box sx={{ width: '1px', height: 30, bgcolor: 'divider', flexShrink: 0 }} />}
        {others.map(card)}
      </Box>
      <Popup open={Boolean(person)} title={person?.name || ''} onClose={() => setShown('')}
        subtitle={person ? `${person.count} pending${person.late ? `, ${person.late} late` : ''}` : ''}>
        {failed && <Alert severity="warning" sx={{ mb: 1 }}>The latest list could not be loaded.</Alert>}
        {person?.count === 0 && <Typography color="text.secondary" sx={{ p: 1 }}>Nothing pending.</Typography>}
        {person?.tasks.length > 0 && <Typography variant="subtitle2" sx={{ px: 1 }}>Tasks ({person.tasks.length})</Typography>}
        {person?.tasks.map((task) => (
          <Box key={task._id} sx={{ px: 1, py: 0.9, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Typography variant="body2" fontWeight={700}>{task.Usertask_name}</Typography>
            <Typography variant="caption" color={isOverdueTask(task) ? 'error' : 'text.secondary'}>{[task.Deadline && `Due ${shortDate(task.Deadline)}`, task.Remark].filter(Boolean).join(' · ')}</Typography>
          </Box>
        ))}
        {person?.orders.length > 0 && <>
          <Typography variant="subtitle2" sx={{ px: 1, pt: person.tasks.length ? 1.5 : 0 }}>Orders ({person.orders.length})</Typography>
          <PendingOrders tasks={person.orders} onOpen={(id) => { setShown(''); navigate(`/orderUpdate/${id}`); }} />
        </>}
      </Popup>
    </>
  );
}
