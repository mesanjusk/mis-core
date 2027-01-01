import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Alert, Box, Button, Chip, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import api from '../apiClient.js';
import { ROUTES } from '../constants/routes';
import { useAuth } from '../context/AuthContext';
import { fetchUsers } from '../services/userService';
import { assignOrderToUser, fetchPendingTasksOverview } from '../services/orderService';
import { homeTabPath } from './homeTabPath';
import { dayCount, errorText, rupees, shortDate } from '../utils/orderNo';
import ConfirmJobBill from '../Components/orders/ConfirmJobBill';
import EnquiryActions from '../Components/orders/EnquiryActions';
import PendingOrders from '../Components/orders/PendingOrders';
import Popup from '../Components/Popup';
import { useReloadOnChange } from '../hooks/useReloadOnChange';

function Tile({ label, value, notes, onClick }) {
  return (
    <Paper variant="outlined" component={onClick ? 'button' : 'div'} type={onClick ? 'button' : undefined} onClick={onClick}
      sx={{ px: 1.5, py: 1, borderRadius: 2, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', textAlign: 'left', font: 'inherit', bgcolor: 'background.paper', color: 'text.primary', cursor: onClick ? 'pointer' : 'default', minWidth: 0, '&:hover': onClick ? { borderColor: 'primary.main' } : undefined }}>
      <Typography variant="caption" color="text.secondary" fontWeight={700}>{label}</Typography>
      <Typography sx={{ fontSize: '1.5rem', fontWeight: 800, lineHeight: 1.25 }}>{value}</Typography>
      {notes.filter(Boolean).map((n) => <Typography key={n} variant="caption" color="text.secondary" component="p">{n}</Typography>)}
    </Paper>
  );
}
Tile.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.node.isRequired, notes: PropTypes.array.isRequired, onClick: PropTypes.func };

function Rows({ rows, render, empty }) {
  if (!rows.length) return <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>{empty}</Typography>;
  return rows.map((row, i) => <Box key={row.key} sx={{ px: 1, py: 1, borderTop: i ? '1px solid' : 0, borderColor: 'divider' }}>{render(row)}</Box>);
}
Rows.propTypes = { rows: PropTypes.array.isRequired, render: PropTypes.func.isRequired, empty: PropTypes.string.isRequired };

/**
 * Enquiry to payment in five cards, from what is already in MIS. A card opens
 * its list. On Home its buttons go into the board's toolbar (`actionsSlot`).
 */
export default function DashboardHome({ active = true, onTeam, onHome = false, actionsSlot = null }) {
  const navigate = useNavigate();
  const { isSuperAdmin } = useAuth();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [enquiries, setEnquiries] = useState([]);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [shown, setShown] = useState('');
  const [work, setWork] = useState(null);
  const root = useRef(null);

  const load = useCallback(async () => {
    try {
      const [flow, open] = await Promise.all([
        api.get('/api/orders/flow/summary', { params: { days }, cache: false }),
        api.get('/api/orders/enquiries', { cache: false }),
      ]);
      setData(flow.data.result);
      setEnquiries(open.data.result || []);
      setError('');
    } catch (e) { setError(errorText(e, 'The dashboard could not be loaded.')); }
  }, [days]);
  // Home stays mounted behind other pages; only the page on screen reloads.
  useReloadOnChange(() => { if (root.current?.offsetParent) load(); }, active);
  // Coming back to the tab shows the latest figures.
  useEffect(() => { if (active) load(); }, [active, load]);
  useEffect(() => { fetchUsers().then((res) => setTeam((res?.data?.result || []).filter((u) => u.User_name && !u.Office_pc))).catch(() => {}); }, []);

  // The popup is drawn over every page, so it closes before the page changes.
  useEffect(() => {
    const close = () => setShown('');
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, []);
  const leave = (path) => { setShown(''); navigate(path); };
  const showWork = () => {
    setShown('work');
    setWork(null);
    // The same list as the board, without enquiries and temporary orders, as counted on the card.
    fetchPendingTasksOverview().then((res) => setWork((res.data?.tasks || []).filter((t) => Number(t.orderNumber) > 0 && !t.isTemporary)))
      .catch((e) => { setShown(''); toast.error(errorText(e, 'The orders could not be loaded.')); });
  };

  const vendors = useMemo(() => {
    const map = new Map();
    for (const j of data?.jobs.open || []) {
      const key = j.vendorUuid || 'none';
      if (!map.has(key)) map.set(key, { key, name: j.vendorName || 'No vendor chosen', jobs: [] });
      map.get(key).jobs.push(j);
    }
    return [...map.values()].sort((a, b) => (a.key === 'none' ? -1 : b.key === 'none' ? 1 : b.jobs.length - a.jobs.length));
  }, [data]);

  const act = async (key, run, message) => {
    setBusy(key);
    try { await run(); toast.success(message); await load(); } catch (e) { toast.error(errorText(e, 'This did not work. Please try again.')); } finally { setBusy(''); }
  };
  const openOrder = (id, text) => <Button size="small" sx={{ p: 0, minWidth: 0, textTransform: 'none', fontWeight: 700, textAlign: 'left' }} onClick={() => leave(`/orderUpdate/${id}`)}>{text}</Button>;

  if (error && !data) return <Alert severity="error" action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!data) return <LinearProgress />;
  const { enquiries: enq, orders, jobs, collect } = data;
  const delivered = orders.deliveredRows || [];
  const withKey = (list, field) => list.map((r) => ({ ...r, key: r[field] }));
  const period = `in ${data.days} days`;

  const lists = {
    enquiries: { title: `Open enquiries (${enquiries.length})`, body: () => (
      <Rows empty="No open enquiries." rows={withKey(enquiries, 'orderId')} render={(e) => (
        <Stack spacing={0.75}>
          <Stack direction="row" justifyContent="space-between" gap={1}>
            <Box sx={{ minWidth: 0 }}>
              {openOrder(e.orderId, `${e.number} · ${e.customerName || 'Customer'}`)}
              <Typography variant="caption" color="text.secondary" component="p" noWrap>{shortDate(e.date)}{e.fromWebsite ? ' · Website' : ''}{e.details ? ` · ${e.details}` : ''}</Typography>
            </Box>
            <TextField select size="small" value="" disabled={busy === e.orderId} sx={{ width: 140, flexShrink: 0 }} inputProps={{ 'aria-label': `Assign ${e.number}` }} SelectProps={{ displayEmpty: true, renderValue: () => e.assignedTo || 'Assign to' }}
              onChange={(ev) => act(e.orderId, () => assignOrderToUser(e.orderId, { assignedTo: ev.target.value }), `${e.number} assigned`)}>
              {team.map((u) => <MenuItem key={u._id} value={u._id}>{u.User_name}</MenuItem>)}
            </TextField>
          </Stack>
          <EnquiryActions id={e.orderId} number={e.number} onDone={load} onLeave={() => setShown('')} />
        </Stack>
      )} />
    ) },
    work: { title: `Orders in work (${work ? work.length : orders.open})`, body: () => (!work ? <LinearProgress />
      : work.length ? <PendingOrders tasks={work} showPerson onOpen={(id) => leave(`/orderUpdate/${id}`)} />
        : <Rows empty="No orders in work." rows={[]} render={() => null} />) },
    jobs: { title: `Jobs pending (${jobs.open.length})`, body: () => (
      <>
        {collect && jobs.toConfirm.length > 0 && <>
          <Typography variant="subtitle2" sx={{ px: 1 }}>Vendor bills to confirm ({jobs.toConfirm.length})</Typography>
          <Rows empty="" rows={withKey(jobs.toConfirm, 'jobUuid')} render={(j) => (
            <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} justifyContent="space-between" alignItems="center">
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" fontWeight={700}>{j.vendorName}</Typography>
                <Typography variant="caption" color="text.secondary">{j.number} · Order {j.orderNumber} · {j.work}{j.quantity > 1 ? ` · ${j.quantity}` : ''}</Typography>
              </Box>
              <ConfirmJobBill jobUuid={j.jobUuid} label={j.number} expected={j.estimatedCost} onDone={load} />
            </Stack>
          )} />
          <Typography variant="subtitle2" sx={{ px: 1, pt: 1.5 }}>By vendor</Typography>
        </>}
        <Rows empty="No jobs pending." rows={vendors} render={(v) => (
          <Box>
            <Typography variant="body2" fontWeight={700} color={v.key === 'none' ? 'error' : 'text.primary'}>{v.name}: {v.jobs.length}</Typography>
            {v.jobs.map((j) => (
              <Stack key={j.jobUuid} direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{ pt: 0.75 }}>
                <Typography variant="caption" sx={{ minWidth: 0 }}>{openOrder(j.orderId, `${j.number} · Order ${j.orderNumber}`)} {j.customerName} · {j.work}</Typography>
                {v.key === 'none' ? <Button size="small" onClick={() => leave(`/orderUpdate/${j.orderId}`)}>Choose</Button>
                  : <Button size="small" variant="outlined" disabled={Boolean(busy)} onClick={() => act(j.jobUuid, () => api.patch(`/api/orders/jobs/${j.jobUuid}`, { done: true }), `${j.number} done`)}>Done</Button>}
              </Stack>
            ))}
          </Box>
        )} />
      </>
    ) },
    delivered: { title: `Delivered ${period} (${orders.delivered})`, body: () => (
      <>
        <Rows empty="Nothing delivered in this period." rows={withKey(delivered, 'orderId')} render={(o) => (
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
            {openOrder(o.orderId, `Order ${o.number} · ${o.customerName || 'Customer'}`)}
            <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{shortDate(o.deliveredAt)}</Typography>
          </Stack>
        )} />
        {orders.delivered > delivered.length && delivered.length > 0 && <Typography variant="caption" color="text.secondary" component="p" sx={{ p: 1 }}>The latest {delivered.length} are shown.</Typography>}
      </>
    ) },
    collect: { title: `To collect (${collect?.count || 0})`, body: () => (
      <>
        <Button size="small" sx={{ mb: 0.5 }} onClick={() => leave(homeTabPath('paymentFollowup'))}>Open Payment Follow-up</Button>
        <Rows empty="Every delivered order is paid." rows={withKey(collect?.rows || [], 'orderId')} render={(o) => (
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
            {openOrder(o.orderId, `Order ${o.number} · ${o.customerName || 'Customer'}`)}
            {o.billed ? <Typography variant="body2" fontWeight={700}>{rupees(o.balance)}</Typography> : <Button size="small" variant="outlined" onClick={() => leave(`/updateDelivery/${o.orderId}`)}>Make bill</Button>}
          </Stack>
        )} />
      </>
    ) },
    performance: { wide: true, title: `${data.team.length > 1 ? 'Team performance' : 'Your work'}, last ${data.days} days`, body: () => (
      <>
        <TableContainer>
          <Table size="small" sx={{ '& td, & th': { whiteSpace: 'nowrap' } }}>
            <TableHead><TableRow>{['Name', 'Enquiries', 'Became orders', 'Orders taken', 'Steps done', 'On time', 'Average time', 'Jobs done', 'Pending now'].map((h, i) => <TableCell key={h} align={i ? 'right' : 'left'} sx={{ fontWeight: 700 }}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>
              {data.team.map((p) => (
                <TableRow key={p.name}>
                  <TableCell sx={{ fontWeight: 700 }}>{p.name}</TableCell>
                  {[p.enquiries, p.converted, p.orders, p.steps].map((n, i) => <TableCell key={i} align="right">{n}</TableCell>)}
                  <TableCell align="right">{p.onTime == null ? '–' : <Chip size="small" variant="outlined" color={p.onTime >= 80 ? 'success' : p.onTime >= 50 ? 'warning' : 'error'} label={`${p.onTime}%`} />}</TableCell>
                  <TableCell align="right">{p.avgHours == null ? '–' : p.avgHours < 24 ? `${p.avgHours} hours` : dayCount(Math.round(p.avgHours / 2.4) / 10)}</TableCell>
                  <TableCell align="right">{p.jobs}</TableCell><TableCell align="right">{p.open}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ px: 1, py: 1 }}>A step is counted for the person the order was with when it moved to the next stage. Nobody has to type anything for this.</Typography>
      </>
    ) },
  };
  const list = lists[shown];
  const actions = (
    <>
      {(isSuperAdmin || data.approvals > 0) && <Button size="small" variant={data.approvals ? 'contained' : 'outlined'} color={data.approvals ? 'warning' : 'primary'} onClick={() => navigate(ROUTES.APPROVALS)}>{data.approvals ? `${data.approvals} edits to approve` : 'Approvals'}</Button>}
      <Button size="small" variant="outlined" onClick={() => setShown('performance')}>{data.team.length > 1 ? 'Team performance' : 'Your work'}</Button>
      {onTeam && <Button size="small" variant="outlined" onClick={onTeam}>Team Follow-up</Button>}
    </>
  );

  return (
    <Stack spacing={1} ref={root}>
      {actionsSlot ? createPortal(actions, actionsSlot) : (
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} alignItems="center" justifyContent={onHome ? 'flex-end' : 'space-between'}>
          {!onHome && <ToggleButtonGroup size="small" exclusive value={days} onChange={(_, v) => v && setDays(v)} aria-label="Period">
            {[[7, '7 days'], [30, '30 days'], [90, '90 days']].map(([v, label]) => <ToggleButton key={v} value={v} sx={{ textTransform: 'none', px: 1.5, py: 0.35 }}>{label}</ToggleButton>)}
          </ToggleButtonGroup>}
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
            {actions}
            {!onHome && <Button size="small" variant="contained" onClick={() => navigate(ROUTES.ORDERS_NEW)}>New order or enquiry</Button>}
          </Stack>
        </Stack>
      )}
      {error && <Alert severity="warning">{error}</Alert>}

      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${collect ? 5 : 4}, minmax(0, 1fr))` } }}>
        <Tile label="1. Open enquiries" value={enq.open} onClick={() => setShown('enquiries')} notes={[`${enq.converted} became orders, ${enq.lost} lost`, enq.avgDays != null && `${dayCount(enq.avgDays)} to confirm on average`]} />
        <Tile label="2. Orders in work" value={orders.open} onClick={showWork} notes={[orders.groups.filter((g) => g.count).map((g) => `${g.label} ${g.count}`).join(', '), orders.late ? `${orders.late} late` : '']} />
        <Tile label="3. Jobs pending" value={jobs.open.length} onClick={() => setShown('jobs')} notes={[`${vendors.length} ${vendors.length === 1 ? 'vendor' : 'vendors'}`, collect && jobs.toConfirm.length > 0 && `${jobs.toConfirm.length} bills to confirm`]} />
        <Tile label="4. Delivered" value={orders.delivered} onClick={() => setShown('delivered')} notes={[period]} />
        {collect && <Tile label="5. To collect" value={rupees(collect.amount)} onClick={() => setShown('collect')} notes={[`${collect.count} delivered ${collect.count === 1 ? 'order' : 'orders'} not paid`]} />}
      </Box>

      <Popup open={Boolean(list)} title={list?.title || ''} maxWidth={list?.wide ? 'lg' : 'sm'} onClose={() => setShown('')}>{list?.body()}</Popup>
    </Stack>
  );
}
DashboardHome.propTypes = { active: PropTypes.bool, onTeam: PropTypes.func, onHome: PropTypes.bool, actionsSlot: PropTypes.object };
