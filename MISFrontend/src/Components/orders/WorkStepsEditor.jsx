import { useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Chip, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';

const COMMON = ['Design', 'Printing', 'Lamination', 'Cutting', 'Binding', 'Frame', 'Fitting', 'Packing'];
const SETS = [['Design', 'Printing'], ['Design', 'Printing', 'Frame', 'Fitting']];
const PER = [['flat', 'per job'], ['per_piece', 'per piece'], ['per_sqft', 'per sq ft'], ['per_running_ft', 'per running ft']];
const key = (v) => String(v || '').trim().toLowerCase();
const step = (name) => ({ name, usual: true, costType: 'none', costAmount: 0 });

/** The work an item goes through. Each one is a tick box on the order. */
export default function WorkStepsEditor({ value, onChange }) {
  const [other, setOther] = useState('');
  const list = value || [];
  const add = (name) => { if (name.trim() && !list.some((s) => key(s.name) === key(name))) onChange([...list, step(name.trim())]); };
  const patch = (i, change) => onChange(list.map((s, at) => (at === i ? { ...s, ...change } : s)));
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2">Work for this item</Typography>
      <Typography variant="caption" color="text.secondary">Shown as tick boxes on every order. The cost is optional: it fills in the vendor&apos;s bill for you.</Typography>
      {!list.length && <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.75}>
        {SETS.map((set) => <Button key={set.length} type="button" size="small" variant="outlined" onClick={() => onChange(set.map(step))}>{set.join(', ')}</Button>)}
      </Stack>}
      {list.map((s, i) => (
        <Stack key={s.name} direction="row" spacing={0.75} alignItems="center">
          <Typography variant="body2" sx={{ flex: 1, minWidth: 70 }}>{i + 1}. {s.name}</Typography>
          <TextField size="small" type="number" label="Cost ₹" value={s.costAmount || ''} sx={{ width: 90 }} inputProps={{ min: 0, step: '0.01', 'aria-label': `Cost of ${s.name}` }}
            onChange={(e) => patch(i, { costAmount: Number(e.target.value) || 0, costType: Number(e.target.value) > 0 ? (s.costType === 'none' || !s.costType ? 'flat' : s.costType) : 'none' })} />
          <TextField select size="small" value={s.costType && s.costType !== 'none' ? s.costType : 'flat'} disabled={!s.costAmount} sx={{ width: 125 }} inputProps={{ 'aria-label': `Cost of ${s.name} is` }} onChange={(e) => patch(i, { costType: e.target.value })}>
            {PER.map(([v, label]) => <MenuItem key={v} value={v}>{label}</MenuItem>)}
          </TextField>
          <IconButton type="button" size="small" aria-label={`Remove ${s.name}`} onClick={() => onChange(list.filter((_, at) => at !== i))}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
        </Stack>
      ))}
      <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.5} alignItems="center">
        {COMMON.filter((n) => !list.some((s) => key(s.name) === key(n))).map((n) => <Chip key={n} size="small" variant="outlined" label={`+ ${n}`} onClick={() => add(n)} />)}
        <TextField size="small" placeholder="Other work" value={other} onChange={(e) => setOther(e.target.value)} sx={{ width: 130 }} inputProps={{ 'aria-label': 'Other work' }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(other); setOther(''); } }} />
        <Button type="button" size="small" disabled={!other.trim()} onClick={() => { add(other); setOther(''); }}>Add</Button>
      </Stack>
    </Stack>
  );
}
WorkStepsEditor.propTypes = { value: PropTypes.array, onChange: PropTypes.func.isRequired };
