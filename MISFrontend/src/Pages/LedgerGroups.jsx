import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useLocation, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, ListItemIcon, Menu, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import PowerSettingsNewRoundedIcon from '@mui/icons-material/PowerSettingsNewRounded';
import PlaylistAddRoundedIcon from '@mui/icons-material/PlaylistAddRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import ConfirmModal from '../Components/ConfirmModal';
import EmptyState from '../Components/EmptyState';
import ExportGuard from '../Components/ExportGuard';
import GroupForm, { Classification } from '../Components/ledgerGroups/GroupForm';
import GroupList from '../Components/ledgerGroups/GroupList';
import GroupTree from '../Components/ledgerGroups/GroupTree';
import LedgerMapping from '../Components/ledgerGroups/LedgerMapping';
import { exportRows, flatten } from '../Components/ledgerGroups/groupModel';
import { ROUTES } from '../constants/routes';
import { useGrantedPermissions } from '../hooks/usePermission';
import { deleteGroup, enableExtendedGroups, fetchGroupTree, setGroupStatus } from '../services/ledgerGroupService';
import { errorText } from '../utils/orderNo';

/** Master → Ledger Groups: the chart of accounts, as a tree or a list. */
export default function LedgerGroups() {
  const granted = useGrantedPermissions();
  const navigate = useNavigate();
  const createLedger = (groupId = '') => navigate(ROUTES.ADD_CUSTOMER, { state: { returnTo: ROUTES.LEDGER_GROUPS, groupId } });
  const can = { create: granted('canCreateLedgerGroups'), edit: granted('canEditLedgerGroups'), status: granted('canChangeLedgerGroupStatus'), remove: granted('canDeleteLedgerGroups') };
  const [tree, setTree] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [view, setView] = useState('tree');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind, group }
  const [menu, setMenu] = useState(null); // { anchor, group }
  const [report, setReport] = useState(null);

  const load = useCallback(async () => {
    try { setTree((await fetchGroupTree()).data.result); setVersion((v) => v + 1); setError(''); } catch (e) { setError(errorText(e, 'The ledger groups could not be loaded.')); }
  }, []);
  // Again on each visit: a ledger may have been added meanwhile.
  const { key } = useLocation();
  useEffect(() => { load(); }, [load, key]);
  const rows = useMemo(() => flatten(tree), [tree]);

  const close = () => setDialog(null);
  const toggle = (id) => setOpen((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  // A new subgroup is shown: everything above it opens.
  const reveal = (parentId) => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    setOpen((now) => { const next = new Set(now); for (let at = byId.get(parentId); at; at = byId.get(at.parent_group_id)) next.add(at.id); return next; });
  };

  async function run(work, message) {
    close();
    try { const res = await work(); toast.success(message); await load(); return res; } catch (e) {
      if (!e?.response?.data?.pendingApproval) toast.error(errorText(e, 'This did not work. Please try again.'));
      return null;
    }
  }
  async function addOptional() {
    const res = await run(enableExtendedGroups, 'The optional groups are ready');
    if (res?.data?.result?.conflicts?.length) setReport(res.data.result);
  }
  function exportExcel() {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(exportRows(rows)), 'Ledger Groups');
    XLSX.writeFile(book, 'LedgerGroups.xlsx');
  }

  const actions = (group) => (
    <>
      {can.create && group.is_active && <Tooltip title="Add subgroup"><IconButton size="small" aria-label={`Add subgroup to ${group.group_name}`} onClick={() => setDialog({ kind: 'add', group })}><AddRoundedIcon fontSize="small" /></IconButton></Tooltip>}
      <IconButton size="small" aria-label={`Actions for ${group.group_name}`} onClick={(e) => setMenu({ anchor: e.currentTarget, group })}><MoreVertRoundedIcon fontSize="small" /></IconButton>
    </>
  );
  const pick = (kind) => { setDialog({ kind, group: menu.group }); setMenu(null); };
  const group = dialog?.group;

  return (
    <Stack spacing={1.5} sx={{ p: { xs: 1, md: 2 }, pb: { xs: 10, md: 10 }, maxWidth: 1300, mx: 'auto' }}>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" gap={1}>
        <Box>
          <Typography variant="h5" component="h1">Ledger Groups</Typography>
          <Typography variant="body2" color="text.secondary">The chart of accounts. Every ledger is in one group, and the group decides where it shows in the reports.</Typography>
        </Box>
        <Stack direction="row" gap={1} flexWrap={{ xs: 'wrap', md: 'nowrap' }} flexShrink={0} alignItems="flex-start">
          <Button variant="outlined" onClick={() => setDialog({ kind: 'mapping' })}>Ledgers without a group</Button>
          {can.create && <Button variant="outlined" onClick={() => setDialog({ kind: 'optional' })}>Optional groups</Button>}
          <ExportGuard><Button variant="outlined" onClick={exportExcel} disabled={!rows.length}>Export</Button></ExportGuard>
          <Button variant="outlined" onClick={() => createLedger()}>Create ledger</Button>
          {can.create && <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setDialog({ kind: 'add' })} disabled={!rows.length}>Add group</Button>}
        </Stack>
      </Stack>

      <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems={{ sm: 'center' }}>
        <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)} aria-label="View">
          <ToggleButton value="tree">Tree</ToggleButton><ToggleButton value="list">List</ToggleButton>
        </ToggleButtonGroup>
        <TextField size="small" label="Search name, code or alias" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ flex: 1 }} inputProps={{ maxLength: 100 }} />
        {view === 'tree' && (
          <Stack direction="row" gap={1}>
            <Button size="small" onClick={() => setOpen(new Set(rows.filter((r) => r.child_count).map((r) => r.id)))}>Expand all</Button>
            <Button size="small" onClick={() => setOpen(new Set())}>Collapse all</Button>
          </Stack>
        )}
      </Stack>

      {error && <Alert severity="error" action={<Button size="small" onClick={load}>Try again</Button>}>{error}</Alert>}
      {!tree && !error && <LinearProgress />}
      {tree && !rows.length && <EmptyState message="The ledger groups are being set up. Open this page again in a minute." />}
      {rows.length > 0 && (view === 'tree'
        ? <GroupTree rows={rows} open={open} onToggle={toggle} search={search} actions={actions} />
        : <GroupList rows={rows} search={search} version={version} actions={actions} />)}

      <Menu open={Boolean(menu)} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => pick('view')}><ListItemIcon><VisibilityRoundedIcon fontSize="small" /></ListItemIcon>View</MenuItem>
        {menu?.group.is_active && <MenuItem onClick={() => createLedger(menu.group.id)}><ListItemIcon><PlaylistAddRoundedIcon fontSize="small" /></ListItemIcon>Create ledger here</MenuItem>}
        {can.edit && <MenuItem onClick={() => pick('edit')}><ListItemIcon><EditRoundedIcon fontSize="small" /></ListItemIcon>Edit</MenuItem>}
        {can.status && <MenuItem onClick={() => pick('status')}><ListItemIcon><PowerSettingsNewRoundedIcon fontSize="small" /></ListItemIcon>{menu?.group.is_active ? 'Deactivate' : 'Activate'}</MenuItem>}
        {can.remove && !menu?.group.is_system_defined && <MenuItem onClick={() => pick('delete')}><ListItemIcon><DeleteOutlineRoundedIcon fontSize="small" color="error" /></ListItemIcon>Delete</MenuItem>}
      </Menu>

      {dialog?.kind === 'add' && <GroupForm rows={rows} parentId={group?.id || ''} onClose={close} onDone={(parentId) => { reveal(parentId); load(); }} />}
      {dialog?.kind === 'edit' && <GroupForm rows={rows} group={group} onClose={close} onDone={load} />}
      {dialog?.kind === 'view' && <GroupView group={group} onClose={close} />}
      {dialog?.kind === 'mapping' && <LedgerMapping rows={rows} canEdit={can.edit} onClose={close} onDone={load} />}
      <ConfirmModal isOpen={dialog?.kind === 'delete'} title={`Delete ${group?.group_name}?`} message="A group with subgroups or ledgers cannot be deleted." confirmText="Delete" onCancel={close} onConfirm={() => run(() => deleteGroup(group.id), 'Group deleted')} />
      <ConfirmModal isOpen={dialog?.kind === 'status'} title={group?.is_active ? `Deactivate ${group?.group_name}?` : `Activate ${group?.group_name}?`}
        message={group?.is_active ? 'It is no longer offered for new ledgers and subgroups. A group in use stays active.' : 'It can be used for ledgers and subgroups again.'}
        confirmText={group?.is_active ? 'Deactivate' : 'Activate'} onCancel={close} onConfirm={() => run(() => setGroupStatus(group.id, !group.is_active), group.is_active ? 'Group deactivated' : 'Group activated')} />
      <ConfirmModal isOpen={dialog?.kind === 'optional'} title="Add the optional groups?" confirmText="Add them" onCancel={close} onConfirm={addOptional}
        message="Groups many businesses use: GST, TDS and TCS, advances, prepaid and outstanding expenses, expense heads, domestic, import and export trade, and returns. Your own groups stay as they are." />
      {report && (
        <Dialog open onClose={() => setReport(null)} fullWidth maxWidth="sm">
          <DialogTitle>Some groups were not added</DialogTitle>
          <DialogContent>{report.conflicts.map((c) => <Typography key={c.group_code} variant="body2" sx={{ mb: 1 }}><strong>{c.group_name}</strong>: {c.reason}</Typography>)}</DialogContent>
          <DialogActions><Button onClick={() => setReport(null)}>Close</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}

function GroupView({ group, onClose }) {
  const facts = [
    ['Group Code', group.group_code], ['Alias', group.alias], ['Under', group.parent_group_name || 'Primary group'], ['Group Type', group.is_system_defined ? 'System' : 'Custom'],
    ['Status', group.is_active ? 'Active' : 'Inactive'], ['Subgroups', group.child_count], ['Ledgers in this group', group.ledger_count], ['Description', group.description], ['Last changed by', group.updated_by],
  ].filter(([, v]) => v !== '' && v != null);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{group.group_name}<Typography variant="body2" color="text.secondary">{group.path}</Typography></DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1, gridTemplateColumns: '1fr 1fr' }}>
            {facts.map(([name, value]) => <div key={name}><Typography component="dt" variant="caption" color="text.secondary">{name}</Typography><Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: 'anywhere' }}>{value}</Typography></div>)}
          </Box>
          <Classification of={group} />
          {group.balance_based_presentation && <Typography variant="caption" color="text.secondary">Reports show it on the side its balance is on: an asset with a debit balance, a liability with a credit balance.</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
GroupView.propTypes = { group: PropTypes.object.isRequired, onClose: PropTypes.func.isRequired };
