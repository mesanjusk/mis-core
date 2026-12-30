import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import api from '../../apiClient.js';
import { fetchVendorMasters } from '../../services/vendorService';
import { vendorChoices } from './serviceWork';

// The services on an order that came from its add-ons: who does each one
// (SK Digital in house, or a vendor of its group) and whether it is done.
export default function ServiceWorkList({ orderUuid, rows, onSaved }) {
  const [vendors, setVendors] = useState([]);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let live = true;
    fetchVendorMasters().then((list) => { if (live) setVendors(Array.isArray(list) ? list : []); }).catch(() => toast.error('Vendors could not be loaded'));
    return () => { live = false; };
  }, []);

  async function save(row, change) {
    setBusy(row.workRowId);
    try {
      const { data } = await api.patch(`/api/orders/orders/${orderUuid}/workrows/${row.workRowId}/service`, change);
      onSaved(data.result);
    } catch (e) {
      toast.error(e?.response?.data?.message || 'The service could not be saved');
    } finally { setBusy(''); }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="mb-2 text-sm font-semibold text-slate-800">Services and who does them</p>
      <ul className="space-y-2">
        {rows.map((row) => {
          const done = row.status === 'done';
          const { group, others } = vendorChoices(row, vendors);
          const option = (v) => <option key={v.Vendor_uuid} value={v.Vendor_uuid}>{v.Vendor_name}{v.In_house ? ' (in house)' : ''}</option>;
          return (
            <li key={row.workRowId} className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs ${done ? 'bg-green-100 text-green-800' : 'bg-slate-50 text-slate-700'}`}>
              <span className="min-w-0">
                <span className="font-semibold">{row.itemName}</span>
                <span className="ml-1 text-slate-500">{row.sourceItemName} · {row.requiredQty} {row.unit}</span>
              </span>
              <span className="flex items-center gap-2">
                <select aria-label={`Who does ${row.itemName}`} disabled={Boolean(busy) || done} value={row.assignedVendorCustomerUuid || ''} onChange={(e) => save(row, { vendorUuid: e.target.value })}
                  className={`max-w-[190px] rounded border bg-white px-2 py-1 text-xs ${row.assignedVendorCustomerUuid ? 'border-slate-300' : 'border-red-400'}`}>
                  <option value="">Choose who does it</option>
                  {row.assignedVendorCustomerUuid && ![...group, ...others].some((v) => v.Vendor_uuid === row.assignedVendorCustomerUuid) && <option value={row.assignedVendorCustomerUuid}>{row.assignedVendorName}</option>}
                  {group.length > 0 && <optgroup label={row.vendorGroup}>{group.map(option)}</optgroup>}
                  <optgroup label={group.length ? 'Others' : 'Vendors'}>{others.map(option)}</optgroup>
                </select>
                <button type="button" disabled={Boolean(busy) || (!done && !row.assignedVendorCustomerUuid)} onClick={() => save(row, { done: !done })} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50">
                  {done ? 'Not done' : 'Done'}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
ServiceWorkList.propTypes = { orderUuid: PropTypes.string.isRequired, rows: PropTypes.array.isRequired, onSaved: PropTypes.func.isRequired };
