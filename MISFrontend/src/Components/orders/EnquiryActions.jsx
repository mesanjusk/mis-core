import { useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { Button, Stack } from '@mui/material';
import api from '../../apiClient.js';
import { ROUTES } from '../../constants/routes';
import { errorText } from '../../utils/orderNo';

/** Convert to order, fill the items first, lost, or open again. onDone gets the saved order. */
export default function EnquiryActions({ id, number, lost = false, onDone, onLeave }) {
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function run(action, body, message) {
    setBusy(true);
    try {
      const { data } = await api.post(`/api/orders/${id}/${action}`, body);
      toast.success(message(data.result));
      onDone(data.result);
    } catch (e) { toast.error(errorText(e, 'This did not work. Please try again.')); } finally { setBusy(false); }
  }
  if (lost) return <Button size="small" variant="outlined" disabled={busy} onClick={() => run('reopen', {}, () => `${number} is open again`)}>Open again</Button>;
  return (
    <Stack direction="row" useFlexGap flexWrap="wrap" gap={0.75}>
      <Button size="small" variant="contained" disabled={busy} onClick={() => run('confirm', {}, (o) => `${number} is now order ${o.Order_Number}`)}>Convert to order</Button>
      <Button size="small" variant="outlined" disabled={busy} onClick={() => { onLeave?.(); navigate(ROUTES.ORDERS_NEW, { state: { enquiryId: id } }); }}>Add items and convert</Button>
      <Button size="small" color="inherit" disabled={busy} onClick={() => {
        const reason = window.prompt(`Why is ${number} lost? (you can leave this empty)`, '');
        if (reason !== null) run('lost', { reason }, () => `${number} marked lost`);
      }}>Lost</Button>
    </Stack>
  );
}
EnquiryActions.propTypes = { id: PropTypes.string.isRequired, number: PropTypes.string.isRequired, lost: PropTypes.bool, onDone: PropTypes.func.isRequired, onLeave: PropTypes.func };
