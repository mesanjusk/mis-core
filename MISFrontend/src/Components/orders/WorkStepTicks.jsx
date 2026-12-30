import PropTypes from 'prop-types';
import { Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** The ticked steps of a line: what staff ticked, else the item's usual ones. */
export const tickedSteps = (steps, value) => (Array.isArray(value) ? value : (steps || []).filter((s) => s.usual !== false).map((s) => s.name));

/** The work of one order line: untick what the customer brings or does not need. */
export default function WorkStepTicks({ steps, value, onChange }) {
  if (!steps?.length) return null;
  const on = tickedSteps(steps, value);
  const toggle = (name) => {
    const next = on.some((n) => same(n, name)) ? on.filter((n) => !same(n, name)) : steps.map((s) => s.name).filter((n) => same(n, name) || on.some((x) => same(x, n)));
    if (next.length) onChange(next);
  };
  return (
    <Stack>
      <Typography variant="caption" color="text.secondary">Work to do (untick what the customer already has)</Typography>
      <Stack direction="row" useFlexGap flexWrap="wrap" columnGap={1}>
        {steps.map((s) => <FormControlLabel key={s.name} sx={{ mr: 1 }} label={s.name} control={<Checkbox size="small" checked={on.some((n) => same(n, s.name))} onChange={() => toggle(s.name)} />} />)}
      </Stack>
    </Stack>
  );
}
WorkStepTicks.propTypes = { steps: PropTypes.array, value: PropTypes.array, onChange: PropTypes.func.isRequired };
