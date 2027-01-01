import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import api from '../../apiClient.js';
import { fetchVendorMasters } from '../../services/vendorService';
import { usePermission } from '../../hooks/usePermission';
import { errorText, rupees } from '../../utils/orderNo';
import { vendorChoices } from './serviceWork';
import ConfirmJobBill from './ConfirmJobBill';

// Every item and add-on of the order is a job: who does it (SK Digital in house,
// or a vendor), whether it is done, and the vendor's bill.
export default function OrderJobs({ orderUuid, workRows = [] }) {
  const [jobs, setJobs] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [busy, setBusy] = useState('');
  const accounts = usePermission('canViewAccounts');

  const load = useCallback(() => api.get(`/api/orders/jobs/of/${orderUuid}`, { cache: false })
    .then(({ data }) => setJobs((data.result || []).filter((j) => j.status !== 'cancelled')))
    .catch(() => { setJobs([]); toast.error('The jobs could not be loaded'); }), [orderUuid]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetchVendorMasters().then((list) => setVendors(Array.isArray(list) ? list : [])).catch(() => {}); }, []);

  async function save(job, change) {
    setBusy(job.job_uuid);
    try { await api.patch(`/api/orders/jobs/${job.job_uuid}`, change); await load(); } catch (e) { toast.error(errorText(e, 'The job could not be saved')); } finally { setBusy(''); }
  }

  if (!jobs?.length) return null;
  const inHouse = (id) => vendors.some((v) => v.Vendor_uuid === id && v.In_house);
  const option = (v) => <option key={v.Vendor_uuid} value={v.Vendor_uuid}>{v.Vendor_name}{v.In_house ? ' (in house)' : ''}</option>;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="mb-2 text-sm font-semibold text-slate-800">Jobs and who does them</p>
      <ul className="space-y-2">
        {jobs.map((job) => {
          const done = job.status === 'completed', label = `J-${job.job_number}`;
          const row = workRows.find((r) => job.order_key === `work:${r.workRowId}`) || {};
          const { group, others } = vendorChoices(row, vendors);
          const fixed = Boolean(job.billedAt) || !job.order_key;
          return (
            <li key={job.job_uuid} className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs ${done ? 'bg-green-50 text-green-900' : 'bg-slate-50 text-slate-700'}`}>
              <span className="min-w-0"><span className="font-semibold">{label}</span> {job.work_name || job.notes || job.job_type}{job.quantity > 1 ? ` · ${job.quantity}` : ''}{job.print_details && <span className="block">{job.print_details}</span>}</span>
              <span className="flex flex-wrap items-center gap-2">
                {fixed ? <span className="font-semibold">{job.vendor_name}</span> : (
                  <select aria-label={`Who does ${label}`} disabled={Boolean(busy) || done} value={job.vendor_uuid || ''} onChange={(e) => save(job, { vendorUuid: e.target.value })}
                    className={`max-w-[180px] rounded border bg-white px-2 py-1 text-xs ${job.vendor_uuid ? 'border-slate-300' : 'border-red-400'}`}>
                    <option value="">Choose who does it</option>
                    {job.vendor_uuid && ![...group, ...others].some((v) => v.Vendor_uuid === job.vendor_uuid) && <option value={job.vendor_uuid}>{job.vendor_name}</option>}
                    {group.length > 0 && <optgroup label={row.vendorGroup}>{group.map(option)}</optgroup>}
                    <optgroup label={group.length ? 'Others' : 'Vendors'}>{others.map(option)}</optgroup>
                  </select>
                )}
                {!fixed && <button type="button" disabled={Boolean(busy) || (!done && !job.vendor_uuid)} onClick={() => save(job, { done: !done })} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 disabled:opacity-50">{done ? 'Not done' : 'Done'}</button>}
                {accounts && job.order_key && done && !inHouse(job.vendor_uuid) && <ConfirmJobBill key={`${job.job_uuid}${job.billedAt}`} jobUuid={job.job_uuid} label={label} expected={job.estimatedCost} billed={job.billedAt ? job.jobValue : null} onDone={load} />}
                {!accounts && job.billedAt && <span>Billed</span>}
                {accounts && !job.order_key && job.jobValue > 0 && <span>{rupees(job.jobValue)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
OrderJobs.propTypes = { orderUuid: PropTypes.string.isRequired, workRows: PropTypes.array };
