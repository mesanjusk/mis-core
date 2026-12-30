import { useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import api from '../../apiClient.js';
import { errorText } from '../../utils/orderNo';

/** The vendor's amount, filled in, and one tap to put it in their account. */
export default function ConfirmJobBill({ jobUuid, label, expected, billed = null, onDone }) {
  const [amount, setAmount] = useState(String(billed ?? (expected || '')));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (billed == null) await api.post(`/api/orders/jobs/${jobUuid}/confirm-cost`, { amount });
      else await api.patch(`/api/orders/jobs/${jobUuid}/cost`, { amount });
      toast.success(`${label}: bill is in the vendor's account`);
      onDone();
    } catch (e) { toast.error(errorText(e, 'The bill could not be saved')); } finally { setBusy(false); }
  }
  return (
    <span className="inline-flex items-center gap-1">
      <span className="text-xs text-slate-600">₹</span>
      <input type="number" min="0" step="0.01" aria-label={`Vendor amount for ${label}`} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
      <button type="button" disabled={busy || amount === '' || (billed != null && Number(amount) === Number(billed))} onClick={save} className="rounded bg-slate-800 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50">{billed == null ? 'Confirm bill' : 'Correct'}</button>
    </span>
  );
}
ConfirmJobBill.propTypes = { jobUuid: PropTypes.string.isRequired, label: PropTypes.string.isRequired, expected: PropTypes.number, billed: PropTypes.number, onDone: PropTypes.func.isRequired };
