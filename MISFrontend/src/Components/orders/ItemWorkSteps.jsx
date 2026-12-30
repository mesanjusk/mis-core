import { useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Button, Checkbox, FormControlLabel, Stack } from '@mui/material';
import api from '../../apiClient.js';
import { errorText } from '../../utils/orderNo';
import WorkStepsEditor from './WorkStepsEditor';

/** The work list of a saved item, for it alone or for its whole group. */
export default function ItemWorkSteps({ item }) {
  const [steps, setSteps] = useState(item.workSteps || []);
  const [wholeGroup, setWholeGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const { data } = await api.put(`/api/items/work-steps/${encodeURIComponent(item.Item_uuid)}`, { steps, wholeGroup });
      setSteps(data.result);
      toast.success(wholeGroup ? `Work list saved for ${data.items} items` : 'Work list saved');
    } catch (e) { toast.error(errorText(e, 'The work list could not be saved')); } finally { setBusy(false); }
  }
  return (
    <Stack spacing={1} sx={{ my: 1.5, p: 1.25, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
      <WorkStepsEditor value={steps} onChange={setSteps} />
      <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" gap={1}>
        <Button type="button" size="small" variant="contained" disabled={busy} onClick={save}>Save work list</Button>
        {item.Item_group && <FormControlLabel label={`Same for every item in ${item.Item_group}`} control={<Checkbox size="small" checked={wholeGroup} onChange={(e) => setWholeGroup(e.target.checked)} />} />}
      </Stack>
    </Stack>
  );
}
ItemWorkSteps.propTypes = { item: PropTypes.object.isRequired };
