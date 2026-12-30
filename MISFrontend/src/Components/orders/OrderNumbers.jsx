import PropTypes from 'prop-types';
import { STAGE_LABELS } from '../../constants/orderStages';
import { dayCount, daysToConfirm, shortDate } from '../../utils/orderNo';
import EnquiryActions from './EnquiryActions';

const BEFORE = new Set(['enquiry', 'quoted', 'approved', 'lost', 'cancelled']);

/** Enquiry and order numbers with their dates, and the steps up to the order. */
export default function OrderNumbers({ order, onChanged }) {
  if (!order.Enquiry_Number) return null;
  const days = daysToConfirm(order), lost = ['lost', 'cancelled'].includes(order.stage);
  const steps = (order.stageHistory || []).filter((h) => BEFORE.has(h.stage));
  const people = [...new Set((order.Status || []).filter((s) => !order.Order_Number || new Date(s.CreatedAt) < new Date(order.createdAt)).map((s) => s.Assigned).filter((n) => n && n !== 'None'))];
  const box = (label, value, extra) => <div><p className="text-xs text-slate-600">{label}</p><p className="text-sm font-semibold text-slate-900">{value}</p>{extra && <p className="text-xs text-slate-600">{extra}</p>}</div>;
  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {box('Enquiry', `E-${order.Enquiry_Number}`, shortDate(order.enquiryDate))}
        {box('Order', order.Order_Number || (lost ? 'Lost' : 'Not confirmed yet'), order.Order_Number ? shortDate(order.createdAt) : order.lostReason)}
        {days != null && box('Days to confirm', dayCount(days), order.confirmedBy && `by ${order.confirmedBy}`)}
        {people.length > 0 && box('Followed up by', people.join(', '))}
      </div>
      {steps.length > 1 && <p className="mt-2 text-xs text-slate-600">{steps.map((h) => `${STAGE_LABELS[h.stage] || h.stage} ${shortDate(h.timestamp)}`).join(' → ')}</p>}
      {!order.Order_Number && order.id && <div className="mt-3"><EnquiryActions id={order.id} number={`E-${order.Enquiry_Number}`} lost={lost} onDone={onChanged} /></div>}
    </div>
  );
}
OrderNumbers.propTypes = { order: PropTypes.object.isRequired, onChanged: PropTypes.func.isRequired };
