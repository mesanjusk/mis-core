import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Alert, Autocomplete, FormControlLabel, MenuItem, Paper, Switch, TextField, Typography } from '@mui/material';
import EditFormDialog, { FieldRow } from '../ui/EditFormDialog';
import { createGroup, updateGroup } from '../../services/ledgerGroupService';
import { errorText } from '../../utils/orderNo';
import { MODES, RECLASSIFY_SECTIONS, canReclassify, inherited, label, selfAndBelow } from './groupModel';

const waits = (e) => Boolean(e?.response?.data?.pendingApproval);

/** Add a group, or edit one. `parentId`: add below this group. */
export default function GroupForm({ rows, group = null, parentId = '', onClose, onDone }) {
  const system = Boolean(group?.is_system_defined);
  const start = useMemo(() => ({
    group_name: group?.group_name || '', alias: group?.alias || '', group_code: group?.group_code || '', parent_group_id: group ? group.parent_group_id || '' : parentId,
    classification_mode: group?.classification_mode || 'INHERIT', account_nature: group?.account_nature || '', reporting_section: group?.reporting_section || '',
    description: group?.description || '', is_active: group ? group.is_active : true,
  }), [group, parentId]);
  const [values, setValues] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (more) => setValues((v) => ({ ...v, ...more }));

  // It cannot go into itself or below itself, nor into a group that is switched off.
  const blocked = useMemo(() => (group ? selfAndBelow(rows, group.id) : new Set()), [rows, group]);
  const parent = rows.find((r) => r.id === values.parent_group_id) || null;
  const reclassify = values.classification_mode === 'RECLASSIFY';
  const result = inherited(parent, values);
  const missing = !values.group_name.trim() || (!system && (!parent || (reclassify && (!canReclassify(parent) || !RECLASSIFY_SECTIONS[values.account_nature]?.includes(values.reporting_section)))));

  const pickParent = (next) => set({
    parent_group_id: next?.id || '',
    ...(next && !canReclassify(next) && reclassify ? { classification_mode: 'INHERIT' } : {}),
  });
  const pickMode = (mode) => set({
    classification_mode: mode,
    ...(mode === 'RECLASSIFY' ? { account_nature: parent.account_nature, reporting_section: RECLASSIFY_SECTIONS[parent.account_nature][0] } : {}),
  });

  async function save(e) {
    e.preventDefault();
    const fields = system ? ['alias', 'description'] : ['group_name', 'alias', 'parent_group_id', 'classification_mode', 'description', ...(reclassify ? ['account_nature', 'reporting_section'] : [])];
    const body = Object.fromEntries(fields.filter((f) => !group || values[f] !== start[f]).map((f) => [f, values[f]]));
    if (group && !Object.keys(body).length) { onClose(); return; }
    // Changed to another place: both words belong together.
    if (group && reclassify && !system && ('classification_mode' in body || 'account_nature' in body || 'reporting_section' in body)) Object.assign(body, { classification_mode: 'RECLASSIFY', account_nature: values.account_nature, reporting_section: values.reporting_section });
    setBusy(true);
    try {
      const res = group ? await updateGroup(group.id, body)
        : await createGroup({ ...body, is_active: values.is_active, ...(values.group_code.trim() ? { group_code: values.group_code.trim() } : {}) });
      toast.success(group ? 'Group saved' : 'Group added');
      onDone(values.parent_group_id, res?.data?.result); onClose();
    } catch (err) {
      if (waits(err)) { onClose(); return; }
      toast.error(errorText(err, 'The group could not be saved.'));
      setBusy(false);
    }
  }

  return (
    <EditFormDialog title={group ? 'Edit group' : parentId ? 'Add subgroup' : 'Add group'} subtitle={group?.path} onClose={onClose} onSubmit={save} busy={busy} disabled={missing} submitLabel={group ? 'Save changes' : 'Add group'}>
      {system && <Alert severity="info">This is a group of MIS. Its alias and description can be changed; the rest stays, because reports depend on it.</Alert>}
      <FieldRow>
        <TextField size="small" autoFocus={!system} required label="Group Name" value={values.group_name} disabled={system} inputProps={{ maxLength: 80 }} onChange={(e) => set({ group_name: e.target.value })} />
        <TextField size="small" label="Alias" value={values.alias} inputProps={{ maxLength: 80 }} onChange={(e) => set({ alias: e.target.value })} />
      </FieldRow>
      {system && !group.parent_group_id ? <TextField size="small" label="Under Group" value="Primary group" disabled /> : (
        <Autocomplete
          size="small" options={rows} value={parent} disabled={system} onChange={(_, next) => pickParent(next)}
          getOptionLabel={(o) => o.path} isOptionEqualToValue={(o, v) => o.id === v.id}
          getOptionDisabled={(o) => blocked.has(o.id) || !o.is_active}
          renderOption={(props, o) => <li {...props} key={o.id}><span style={{ paddingLeft: o.depth * 16 }}>{o.depth ? '› ' : ''}{o.group_name}{o.is_active ? '' : ' (inactive)'}</span></li>}
          renderInput={(params) => <TextField {...params} required={!system} label="Under Group" />}
        />
      )}
      <TextField size="small" label="Group Code" value={values.group_code} disabled={Boolean(group)} inputProps={{ maxLength: 40 }} onChange={(e) => set({ group_code: e.target.value.toUpperCase() })}
        helperText={group ? 'The code of a group never changes.' : 'Leave empty for the next code.'} />

      {!system && parent && (
        <TextField size="small" select label="Accounting" value={values.classification_mode} onChange={(e) => pickMode(e.target.value)}>
          {MODES.filter(([mode]) => mode !== 'RECLASSIFY' || canReclassify(parent)).map(([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem>)}
        </TextField>
      )}
      {!system && parent && reclassify && (
        <FieldRow>
          <TextField size="small" select label="Shown as" value={values.account_nature} onChange={(e) => set({ account_nature: e.target.value, reporting_section: RECLASSIFY_SECTIONS[e.target.value][0] })}>
            {Object.keys(RECLASSIFY_SECTIONS).map((v) => <MenuItem key={v} value={v}>{label(v)}</MenuItem>)}
          </TextField>
          <TextField size="small" select label="In section" value={values.reporting_section} onChange={(e) => set({ reporting_section: e.target.value })}>
            {RECLASSIFY_SECTIONS[values.account_nature].map((v) => <MenuItem key={v} value={v}>{label(v)}</MenuItem>)}
          </TextField>
        </FieldRow>
      )}
      <Classification of={system ? group : result} />

      <TextField size="small" label="Description" value={values.description} multiline minRows={2} inputProps={{ maxLength: 300 }} onChange={(e) => set({ description: e.target.value })} />
      {!group && <FormControlLabel label="Active" control={<Switch checked={values.is_active} onChange={(e) => set({ is_active: e.target.checked })} />} />}
    </EditFormDialog>
  );
}
GroupForm.propTypes = { rows: PropTypes.array.isRequired, group: PropTypes.object, parentId: PropTypes.string, onClose: PropTypes.func.isRequired, onDone: PropTypes.func.isRequired };

/** The accounting fields a group has, to read. */
export function Classification({ of }) {
  if (!of) return <Typography variant="body2" color="text.secondary">Choose the group it goes under; the accounting fields follow from it.</Typography>;
  const fields = [
    ['Account Nature', label(of.account_nature)], ['Normal Balance', label(of.normal_balance)], ['Financial Statement', label(of.financial_statement)],
    ['Reporting Section', label(of.reporting_section)], ['Affects Gross Profit', of.affects_gross_profit ? 'Yes' : 'No'],
  ];
  return (
    <Paper variant="outlined" component="dl" sx={{ p: 1.5, m: 0, borderRadius: 2, display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' } }}>
      {fields.map(([name, value]) => (
        <div key={name}>
          <Typography component="dt" variant="caption" color="text.secondary">{name}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0 }}>{value}</Typography>
        </div>
      ))}
    </Paper>
  );
}
Classification.propTypes = { of: PropTypes.object };
