import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, ButtonBase, Typography } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import { ADMIN_ROLES, isRoleAllowed, normalizeRoleKey } from '../constants/roles';
import { fetchPendingTasksOverview } from '../services/orderService';
import { fetchUsertasks, isOpenTask, isOverdueTask } from '../services/taskService';
import { fetchUsers } from '../services/userService';
import { fetchAttendanceForDay } from '../services/attendanceService';
import { indiaToday } from '../utils/indiaToday';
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
  const people = new Map(users.filter((u) => u.User_name && !u.Office_pc).map((u) => [key(u.User_name), { name: u.User_name, uuid: u.User_uuid, user: true, orders: [], tasks: [] }]));
  for (const group of byUser) {
    if (!people.has(key(group.userName))) people.set(key(group.userName), { name: group.userName, user: false, orders: [], tasks: [] });
    people.get(key(group.userName)).orders.push(...group.tasks);
  }
  for (const task of tasks) people.get(key(task.User))?.tasks.push(task);
  return [...people.values()]
    .map((p) => ({ ...p, count: p.orders.length + p.tasks.length, late: p.orders.filter((o) => o.overdue).length + p.tasks.filter(isOverdueTask).length }))
    .sort((a, b) => Number(b.user) - Number(a.user) || b.count - a.count || a.name.localeCompare(b.name));
}

// Soft shades, one per person: card, border, text.
const SHADES = [
  ['#E3F0FB', '#B5D5F0', '#1F5F96'], ['#EDE7F9', '#CFC2EE', '#5B4596'], ['#FDEBDD', '#F3CDB0', '#935223'], ['#E0F4EE', '#B0DDD0', '#23695A'],
  ['#FCF4D4', '#EBDA98', '#77610F'], ['#FBE6EF', '#F0BFD3', '#96365F'], ['#DFF3F7', '#ABDAE4', '#1F6675'], ['#EEF1E0', '#D0D8AE', '#59662A'],
];
const PLAIN = ['#F5F7FA', '#D9E0E7', '#5B6B7B'];
const PRESENCE = { true: ['success.main', 'present today'], false: ['error.main', 'absent today'] };

function PersonCard({ person, present, shade, onClick }) {
  const { name, count, late } = person;
  const [bg, border, color] = shade || PLAIN;
  const [dot, presence] = PRESENCE[present] || [];
  const label = [`${count} pending`, late && `${late} late`, presence].filter(Boolean).join(', ');
  return (
    <ButtonBase onClick={onClick} aria-label={`${name}: ${label}`} title={label}
      sx={{
        flex: { xs: '0 0 auto', md: '1 0 84px' }, flexDirection: 'column', minWidth: { xs: 76, md: 'max-content' }, maxWidth: { xs: 132, md: 190 }, height: 42, px: 1.25, borderRadius: 2,
        border: '1px solid', borderColor: border, bgcolor: bg, color, '&:hover': { borderColor: color },
      }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, maxWidth: '100%' }}>
        {dot && <Box sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, bgcolor: dot, border: '1.5px solid #fff' }} />}
        <Typography noWrap sx={{ maxWidth: 130, fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, lineHeight: 1.3 }}>{name}</Typography>
      </Box>
      <Typography sx={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1.15 }}>
        {count}{late > 0 && <Box component="span" sx={{ ml: 0.5, fontSize: '0.62rem', fontWeight: 700, color: 'error.main' }}>{late} late</Box>}
      </Typography>
    </ButtonBase>
  );
}
PersonCard.propTypes = { person: PropTypes.object.isRequired, present: PropTypes.bool, shade: PropTypes.array, onClick: PropTypes.func.isRequired };

/** Everyone's pending work, as small cards in the top bar. A card opens the list. */
export default function PeopleBar() {
  const navigate = useNavigate();
  const { userName, userGroup } = useAuth();
  const isAdmin = isRoleAllowed(ADMIN_ROLES, normalizeRoleKey(userGroup || ''));
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  // Who marked attendance today, for admins only; null while it is not known.
  const [attended, setAttended] = useState(null);
  const [shown, setShown] = useState('');

  const load = useCallback(async () => {
    if (isAdmin) fetchAttendanceForDay(indiaToday())
      .then((res) => setAttended(new Set((res.data?.result || []).filter((r) => r.User?.length).map((r) => r.Employee_uuid))))
      .catch(() => setAttended(null));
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
  // By name, so that a person keeps their colour when the order of the cards changes.
  const names = users.map((p) => p.name).sort((a, b) => a.localeCompare(b));
  const card = (p) => <PersonCard key={p.name} person={p} present={p.user && attended ? attended.has(p.uuid) : undefined}
    shade={p.user ? SHADES[names.indexOf(p.name) % SHADES.length] : undefined} onClick={() => setShown(p.name)} />;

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
