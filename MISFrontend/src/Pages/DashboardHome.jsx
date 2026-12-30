import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Alert, Box, Button, Chip, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import api from '../apiClient.js';
import { ROUTES } from '../constants/routes';
import { useAuth } from '../context/AuthContext';
import { fetchUsers } from '../services/userService';
import { assignOrderToUser } from '../services/orderService';
import { homeTabPath } from './homeTabPath';
import { dayCount, errorText, rupees, shortDate } from '../utils/orderNo';
import ConfirmJobBill from '../Components/orders/ConfirmJobBill';
import EnquiryActions from '../Components/orders/EnquiryActions';

const SHOWN = 8;

function Tile({ label, value, notes, onClick }) {
  return (
    <Paper variant="outlined" component={onClick ? 'button' : 'div'} type={onClick ? 'button' : undefined} onClick={onClick}
      sx={{ p: 1.5, borderRadius: 2, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', textAlign: 'left', font: 'inherit', bgcolor: 'background.paper', color: 'text.primary', cursor: onClick ? 'pointer' : 'default', minWidth: 0, '&:hover': onClick ? { borderColor: 'primary.main' } : undefined }}>
      <Typography variant="caption" color="text.secondary" fontWeight={700}>{label}</Typography>
      <Typography sx={{ fontSize: '1.5rem', fontWeight: 800, lineHeight: 1.25 }}>{value}</Typography>
      {notes.filter(Boolean).map((n) => <Typography key={n} variant="caption" color="text.secondary" component="p">{n}</Typography>)}
    </Paper>
  );
}
Tile.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.node.isRequired, notes: PropTypes.array.isRequired, onClick: PropTypes.func };

/** A list that shows its first rows and opens on request. */
function Section({ id, title, count, rows, render, empty, action }) {
  const [all, setAll] = useState(false);
  return (
    <Paper variant="outlined" id={id} sx={{ borderRadius: 2, minWidth: 0, scrollMarginTop: 8 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Typography variant="subtitle2">{title}{count ? ` (${count})` : ''}</Typography>{action}
      </Stack>
      {rows.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>{empty}</Typography>}
      {(all ? rows : rows.slice(0, SHOWN)).map((row, i) => <Box key={row.key} sx={{ px: 1.5, py: 1, borderTop: i ? '1px solid' : 0, borderColor: 'divider' }}>{render(row)}</Box>)}
      {rows.length > SHOWN && <Button size="small" sx={{ m: 0.5 }} onClick={() => setAll((v) => !v)}>{all ? 'Show less' : `Show all ${rows.length}`}</Button>}
    </Paper>
  );
}
Section.propTypes = { id: PropTypes.string, title: PropTypes.string.isRequired, count: PropTypes.number, rows: PropTypes.array.isRequired, render: PropTypes.func.isRequired, empty: PropTypes.string.isRequired, action: PropTypes.node };

/** Enquiry to payment on one screen, from what is already in MIS. */
export default function DashboardHome({ active = true }) {
  const navigate = useNavigate();
  const { isSuperAdmin } = useAuth();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [enquiries, setEnquiries] = useState([]);
  const [team, setTeam] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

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
  // Coming back to the tab shows the latest figures.
  useEffect(() => { if (active) load(); }, [active, load]);
  useEffect(() => { fetchUsers().then((res) => setTeam((res?.data?.result || []).filter((u) => u.User_name))).catch(() => {}); }, []);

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
  const openOrder = (id, text) => <Button size="small" sx={{ p: 0, minWidth: 0, textTransform: 'none', fontWeight: 700, textAlign: 'left' }} onClick={() => navigate(`/orderUpdate/${id}`)}>{text}</Button>;

  if (error && !data) return <Alert severity="error" action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!data) return <LinearProgress />;
  const { enquiries: enq, orders, jobs, collect } = data;
  const late = orders.late ? `${orders.late} late` : '';
  const withKey = (list, field) => list.map((r) => ({ ...r, key: r[field] }));
  const goTo = (id) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} alignItems="center" justifyContent="space-between">
        <ToggleButtonGroup size="small" exclusive value={days} onChange={(_, v) => v && setDays(v)} aria-label="Period">
          {[[7, '7 days'], [30, '30 days'], [90, '90 days']].map(([v, label]) => <ToggleButton key={v} value={v} sx={{ textTransform: 'none', px: 1.5 }}>{label}</ToggleButton>)}
        </ToggleButtonGroup>
        <Stack direction="row" gap={1}>
          {(isSuperAdmin || data.approvals > 0) && <Button size="small" variant={data.approvals ? 'contained' : 'outlined'} color={data.approvals ? 'warning' : 'inherit'} onClick={() => navigate(ROUTES.APPROVALS)}>{data.approvals ? `${data.approvals} edits to approve` : 'Approvals'}</Button>}
          <Button size="small" variant="contained" onClick={() => navigate(ROUTES.ORDERS_NEW)}>New order or enquiry</Button>
        </Stack>
      </Stack>
      {error && <Alert severity="warning">{error}</Alert>}

      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${collect ? 5 : 4}, minmax(0, 1fr))` } }}>
        <Tile label="1. Open enquiries" value={enq.open} onClick={goTo('dash-enquiries')} notes={[`${enq.converted} became orders, ${enq.lost} lost`, enq.avgDays != null && `${dayCount(enq.avgDays)} to confirm on average`]} />
        <Tile label="2. Orders in work" value={orders.open} onClick={() => navigate(homeTabPath('workflow'))} notes={[orders.groups.filter((g) => g.count).map((g) => `${g.label} ${g.count}`).join(', '), late]} />
        <Tile label="3. Jobs pending" value={jobs.open.length} onClick={goTo('dash-jobs')} notes={[`${vendors.length} ${vendors.length === 1 ? 'vendor' : 'vendors'}`, collect && jobs.toConfirm.length > 0 && `${jobs.toConfirm.length} bills to confirm`]} />
        <Tile label="4. Delivered" value={orders.delivered} notes={[`in ${data.days} days`]} />
        {collect && <Tile label="5. To collect" value={rupees(collect.amount)} onClick={goTo('dash-collect')} notes={[`${collect.count} delivered ${collect.count === 1 ? 'order' : 'orders'} not paid`]} />}
      </Box>

      <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } }}>
        <Section id="dash-enquiries" title="Open enquiries" count={enquiries.length} empty="No open enquiries." rows={withKey(enquiries, 'orderId')} render={(e) => (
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
            <EnquiryActions id={e.orderId} number={e.number} onDone={load} />
          </Stack>
        )} />

        <Stack spacing={1.5} sx={{ minWidth: 0 }}>
          {collect && jobs.toConfirm.length > 0 && <Section title="Vendor bills to confirm" count={jobs.toConfirm.length} empty="" rows={withKey(jobs.toConfirm, 'jobUuid')} render={(j) => (
            <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} justifyContent="space-between" alignItems="center">
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" fontWeight={700}>{j.vendorName}</Typography>
                <Typography variant="caption" color="text.secondary">{j.number} · Order {j.orderNumber} · {j.work}{j.quantity > 1 ? ` · ${j.quantity}` : ''}</Typography>
              </Box>
              <ConfirmJobBill jobUuid={j.jobUuid} label={j.number} expected={j.estimatedCost} onDone={load} />
            </Stack>
          )} />}
          <Section id="dash-jobs" title="Jobs pending by vendor" count={jobs.open.length} empty="No jobs pending." rows={vendors} render={(v) => (
            <Box component="details">
              <Box component="summary" sx={{ cursor: 'pointer', fontSize: '0.83rem', fontWeight: 700, color: v.key === 'none' ? 'error.main' : 'text.primary' }}>{v.name}: {v.jobs.length}</Box>
              {v.jobs.map((j) => (
                <Stack key={j.jobUuid} direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{ pt: 0.75 }}>
                  <Typography variant="caption" sx={{ minWidth: 0 }}>{openOrder(j.orderId, `${j.number} · Order ${j.orderNumber}`)} {j.customerName} · {j.work}</Typography>
                  {v.key === 'none' ? <Button size="small" onClick={() => navigate(`/orderUpdate/${j.orderId}`)}>Choose</Button>
                    : <Button size="small" variant="outlined" disabled={Boolean(busy)} onClick={() => act(j.jobUuid, () => api.patch(`/api/orders/jobs/${j.jobUuid}`, { done: true }), `${j.number} done`)}>Done</Button>}
                </Stack>
              ))}
            </Box>
          )} />
        </Stack>
      </Box>

      {collect && <Section id="dash-collect" title="Payment to collect" count={collect.count} empty="Every delivered order is paid." rows={withKey(collect.rows, 'orderId')}
        action={<Button size="small" onClick={() => navigate(homeTabPath('paymentFollowup'))}>Payment Follow-up</Button>} render={(o) => (
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
            {openOrder(o.orderId, `Order ${o.number} · ${o.customerName || 'Customer'}`)}
            {o.billed ? <Typography variant="body2" fontWeight={700}>{rupees(o.balance)}</Typography> : <Button size="small" variant="outlined" onClick={() => navigate(`/updateDelivery/${o.orderId}`)}>Make bill</Button>}
          </Stack>
        )} />}

      <Paper variant="outlined" sx={{ borderRadius: 2 }}>
        <Typography variant="subtitle2" sx={{ px: 1.5, py: 1 }}>{data.team.length > 1 ? 'Team performance' : 'Your work'}, last {data.days} days</Typography>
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
        <Typography variant="caption" color="text.secondary" component="p" sx={{ px: 1.5, py: 1 }}>A step is counted for the person the order was with when it moved to the next stage. Nobody has to type anything for this.</Typography>
      </Paper>
    </Stack>
  );
}
DashboardHome.propTypes = { active: PropTypes.bool };
