
import { orderNo } from '../utils/orderNo';

export default function OrderHeader({ values }) {
  return (
    <div className="flex items-center gap-3 mb-2">
      <div className="min-w-10 h-10 px-2 bg-gray-100 rounded-full flex items-center justify-center text-base">
        <strong className="text-gray-500">{orderNo(values)}</strong>
      </div>
      <div>
        <strong className="text-lg text-gray-900">
          {values.Customer_name}
        </strong>
        {values.Remark && (
          <div className="text-xs text-gray-500 mt-0.5">{values.Remark}</div>
        )}
      </div>
    </div>
  );
}
