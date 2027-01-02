import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Alert, Autocomplete, Box, Button, Card, CardActionArea, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, LinearProgress, MenuItem, Paper,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import PrintRoundedIcon from '@mui/icons-material/PrintRounded';
import api from '../apiClient.js';
import { listPath } from '../constants/routes';
import { errorText } from '../utils/orderNo';

// An edit that waits for the super admin has its own message (apiClient).
const showError = (e) => { if (!e?.response?.data?.pendingApproval) toast.error(errorText(e, 'This did not work. Please try again.')); };
const waits = (e) => Boolean(e?.response?.data?.pendingApproval);

/** All lists with their number of entries; one list when the address names it. */
export default function MasterLists() {
  const { kind } = useParams();
  return kind ? <OneList key={kind} kind={kind} /> : <AllLists />;
}

function AllLists() {
  const [lists, setLists] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.get('/api/masters', { cache: false }).then(({ data }) => setLists(data.result)).catch((e) => setError(errorText(e, 'The lists could not be loaded.')));
  }, []);
  useEffect(load, [load]);
  if (error) return <Alert severity="error" sx={{ m: 2 }} action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!lists) return <LinearProgress />;
  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, maxWidth: 1100, mx: 'auto' }}>
      <Box>
        <Typography variant="h5" component="h1">Master Lists</Typography>
        <Typography variant="body2" color="text.secondary">Everything the dashboard offers in its dropdowns. Open a list to add, edit or delete.</Typography>
      </Box>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)', md: 'repeat(4, 1fr)' } }}>
        {lists.map((l) => (
          <Card key={l.key} variant="outlined" sx={{ borderRadius: 2 }}>
            <CardActionArea component={Link} to={l.path || listPath(l.key)} sx={{ p: 1.5, height: '100%' }}>
              <Typography variant="h6">{l.count}</Typography>
              <Typography variant="body2">{l.title}</Typography>
            </CardActionArea>
          </Card>
        ))}
      </Box>
    </Stack>
  );
}

const shown = (field, value) => {
  if (field.type === 'check') return value ? 'Yes' : 'No';
  if (field.type === 'people') return field.options.filter(([v]) => value.includes(v)).map(([, name]) => name).join(', ') || 'Nobody yet';
  if (field.type !== 'select') return value === '' ? '' : String(value);
  if (field.key === 'parentGroup_uuid' && !value) return '';
  return field.options.find(([v]) => v === value)?.[1] || value;
};

function OneList({ kind }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/api/masters/${kind}`, { cache: false });
      setList(data.result); setError('');
    } catch (e) { setError(errorText(e, 'The list could not be loaded.')); }
  }, [kind]);
  useEffect(() => { load(); }, [load]);
  // "Add Customer Group" links open the form at once.
  useEffect(() => { if (list && params.get('add')) { setForm({}); setParams({}, { replace: true }); } }, [list, params, setParams]);

  const rows = useMemo(() => (list?.rows || []).filter((r) => `${r.name} ${list.fields.map((f) => shown(f, r.values[f.key])).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())), [list, search]);

  if (error) return <Alert severity="error" sx={{ m: 2 }} action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>;
  if (!list) return <LinearProgress />;
  const actions = (r) => (
    <Stack direction="row" justifyContent="flex-end">
      <IconButton size="small" aria-label={`Edit ${r.name}`} onClick={() => setForm(r)}><EditRoundedIcon fontSize="small" /></IconButton>
      <IconButton size="small" aria-label={`Delete ${r.name}`} color="error" onClick={() => setLeaving(r)}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
    </Stack>
  );
  const columns = list.fields.filter((f) => f.type !== 'text');
  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, maxWidth: 1100, mx: 'auto' }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" gap={1}>
        <Box>
          <Button size="small" onClick={() => navigate(listPath())} sx={{ ml: -0.75, textTransform: 'none' }}>All lists</Button>
          <Typography variant="h5" component="h1">{list.title} ({list.rows.length})</Typography>
          {list.help && <Typography variant="body2" color="text.secondary">{list.help}</Typography>}
        </Box>
        <Stack direction="row" gap={1} alignItems="flex-start" flexShrink={0}>
          <Button variant="outlined" startIcon={<PrintRoundedIcon />} onClick={() => window.print()}>Print</Button>
          <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setForm({})}>Add</Button>
        </Stack>
      </Stack>
      <TextField size="small" label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!rows.length && <Typography color="text.secondary">{list.rows.length ? 'Nothing matches the search.' : 'This list is empty.'}</Typography>}

      {rows.length > 0 && <Paper variant="outlined" sx={{ borderRadius: 2, overflowX: 'auto', display: { xs: 'none', md: 'block' } }}>
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Name</TableCell>{columns.map((f) => <TableCell key={f.key}>{f.label}</TableCell>)}<TableCell>Used by</TableCell><TableCell />
          </TableRow></TableHead>
          <TableBody>{rows.map((r) => (
            <TableRow key={r.id} hover>
              <TableCell sx={{ fontWeight: 600 }}>{r.name}</TableCell>
              {columns.map((f) => <TableCell key={f.key}>{shown(f, r.values[f.key])}</TableCell>)}
              <TableCell sx={{ color: 'text.secondary' }}>{r.usedText || 'Not used'}</TableCell>
              <TableCell sx={{ width: 88 }}>{actions(r)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </Paper>}
      <Stack spacing={1} sx={{ display: { xs: 'flex', md: 'none' } }}>
        {rows.map((r) => (
          <Paper key={r.id} variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
            <Stack direction="row" justifyContent="space-between" gap={1}>
              <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography variant="subtitle2">{r.name}</Typography>
                {columns.map((f) => [f, shown(f, r.values[f.key])]).filter(([, v]) => v).map(([f, v]) => <Typography key={f.key} variant="caption" component="div">{f.label}: {v}</Typography>)}
                <Typography variant="caption" color="text.secondary">{r.usedText ? `Used by ${r.usedText}` : 'Not used'}</Typography>
              </Box>
              {actions(r)}
            </Stack>
          </Paper>
        ))}
      </Stack>
      {form && <EntryForm kind={kind} list={list} row={form.id ? form : null} onClose={() => setForm(null)} onDone={load} />}
      {leaving && <DeleteEntry kind={kind} list={list} row={leaving} onClose={() => setLeaving(null)} onDone={load} />}
    </Stack>
  );
}
OneList.propTypes = { kind: PropTypes.string.isRequired };

/** What a new entry starts with. A required choice starts empty unless there is a harmless one. */
function firstValue(kind, field) {
  if (field.type === 'check') return kind === 'task-groups';
  if (field.type === 'people') return [];
  if (field.type !== 'select') return '';
  if (field.required) return field.options.some(([v]) => v === 'none') ? 'none' : '';
  return field.options[0]?.[0] ?? '';
}

function EntryForm({ kind, list, row, onClose, onDone }) {
  const start = useMemo(() => ({ name: row?.name || '', ...Object.fromEntries(list.fields.map((f) => [f.key, row ? row.values[f.key] : firstValue(kind, f)])) }), [kind, list, row]);
  const [values, setValues] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));
  // An older entry may still lack a choice that is required now; it can be saved without it.
  const needed = (f) => Boolean(f.required && !f.derivedFrom && !(row && start[f.key] === ''));
  const missing = values.name.trim().length < 2 || list.fields.some((f) => needed(f) && !values[f.key]);
  // A field another choice decides: the type of a ledger comes from its group.
  const decided = (f) => (f.derivedFrom && list.fields.find((d) => d.key === f.derivedFrom)?.options.find(([v]) => v === values[f.derivedFrom] && v)?.[2]) || '';

  async function save(e) {
    e.preventDefault();
    // Only what changed, so an approval shows exactly that.
    const sent = Object.entries(values).filter(([k]) => !list.fields.some((f) => f.key === k && f.derivedFrom && (!row || decided(f))));
    const body = Object.fromEntries(row ? sent.filter(([k, v]) => v !== start[k]) : sent);
    if (row && !Object.keys(body).length) { onClose(); return; }
    setBusy(true);
    try {
      if (row) await api.put(`/api/masters/${kind}/${encodeURIComponent(row.id)}`, body); else await api.post(`/api/masters/${kind}`, body);
      toast.success('Saved');
      onClose(); onDone();
    } catch (err) {
      showError(err);
      if (waits(err)) onClose(); else setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={save}>
        <DialogTitle>{row ? 'Edit' : 'Add'} {list.one}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <TextField size="small" autoFocus required label="Name" value={values.name} disabled={Boolean(row?.locked.name)} inputProps={{ maxLength: 80 }} onChange={(e) => set('name', e.target.value)}
              helperText={row?.locked.name || (row?.used ? `${row.usedText} will show the new name.` : undefined)} />
            {list.fields.map((f) => {
              if (f.type === 'check') return (
                <FormControlLabel key={f.key} control={<Checkbox checked={Boolean(values[f.key])} onChange={(e) => set(f.key, e.target.checked)} />}
                  label={<>{f.label}{f.help && <Typography variant="caption" component="p" color="text.secondary">{f.help}</Typography>}</>} />
              );
              if (f.type === 'people') return (
                <Autocomplete key={f.key} multiple size="small" disableCloseOnSelect options={f.options} getOptionLabel={([, name]) => name} isOptionEqualToValue={([a], [b]) => a === b}
                  value={f.options.filter(([v]) => values[f.key].includes(v))} onChange={(_, chosen) => set(f.key, chosen.map(([v]) => v))}
                  renderInput={(props) => <TextField {...props} label={f.label} helperText="Choose one or more people." />} />
              );
              if (f.derivedFrom && (!row || decided(f))) return <TextField key={f.key} size="small" disabled label={f.label} value={decided(f)} helperText="Comes from the group." />;
              if (f.type !== 'select') return <TextField key={f.key} size="small" type={f.type} label={f.label} helperText={row ? undefined : f.help} value={values[f.key]} onChange={(e) => set(f.key, e.target.value)} />;
              const known = f.options.filter(([v]) => !(f.key === 'parentGroup_uuid' && v === row?.id));
              // A value from before this screen stays selectable for its own entry.
              const options = values[f.key] === '' || known.some(([v]) => v === values[f.key]) ? known : [...known, [values[f.key], values[f.key]]];
              return (
                <TextField key={f.key} size="small" select required={needed(f)} label={f.label} value={values[f.key]} disabled={Boolean(row?.locked.name) && f.key === 'Account_type'} onChange={(e) => set(f.key, e.target.value)}>
                  {options.map(([v, label]) => <MenuItem key={v} value={v}>{label}</MenuItem>)}
                </TextField>
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="contained" disabled={busy || missing}>Save</Button></DialogActions>
      </form>
    </Dialog>
  );
}
const listShape = PropTypes.shape({ one: PropTypes.string, fields: PropTypes.array, rows: PropTypes.array });
const rowShape = PropTypes.shape({ id: PropTypes.string, name: PropTypes.string, values: PropTypes.object, used: PropTypes.number, usedText: PropTypes.string, subs: PropTypes.number, locked: PropTypes.object });
EntryForm.propTypes = { kind: PropTypes.string.isRequired, list: listShape.isRequired, row: rowShape, onClose: PropTypes.func.isRequired, onDone: PropTypes.func.isRequired };

function DeleteEntry({ kind, list, row, onClose, onDone }) {
  const [moveTo, setMoveTo] = useState('');
  const [busy, setBusy] = useState(false);
  const stop = row.locked.delete || (row.subs ? `${row.name} has sub groups. Move or delete them first.` : '');
  const others = list.rows.filter((r) => r.id !== row.id);
  async function go() {
    setBusy(true);
    try {
      await api.delete(`/api/masters/${kind}/${encodeURIComponent(row.id)}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`);
      toast.success('Deleted');
      onClose(); onDone();
    } catch (err) {
      showError(err);
      if (waits(err)) onClose(); else setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Delete {row.name}?</DialogTitle>
      <DialogContent>
        {stop ? <Alert severity="info">{stop}</Alert> : row.used ? (
          <Stack spacing={1.5}>
            <Typography variant="body2">It is used by {row.usedText}. Choose where they go; then it is deleted.</Typography>
            <TextField size="small" select label="Move them to" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} helperText={others.length ? undefined : 'Add another entry first.'}>
              {others.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
            </TextField>
          </Stack>
        ) : <Typography variant="body2">{row.usedText ? `${row.usedText} keep this name.` : 'Nothing uses it.'}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{stop ? 'Close' : 'Cancel'}</Button>
        {!stop && <Button color="error" variant="contained" disabled={busy || (row.used > 0 && !moveTo)} onClick={go}>{row.used ? 'Move and delete' : 'Delete'}</Button>}
      </DialogActions>
    </Dialog>
  );
}
DeleteEntry.propTypes = { kind: PropTypes.string.isRequired, list: listShape.isRequired, row: rowShape.isRequired, onClose: PropTypes.func.isRequired, onDone: PropTypes.func.isRequired };
