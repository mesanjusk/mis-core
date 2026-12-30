/** What staff call it: "45" for an order, "E-12" for an enquiry not yet confirmed. */
export const orderNo = (o) => (o?.Order_Number ? String(o.Order_Number) : o?.Enquiry_Number ? `E-${o.Enquiry_Number}` : '');

const day = (v) => { const d = new Date(v); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
/** Whole days from the enquiry to the order. */
export const daysToConfirm = (o) => (o?.Order_Number && o?.enquiryDate && o?.createdAt ? Math.max(0, Math.round((day(o.createdAt) - day(o.enquiryDate)) / 86400000)) : null);

export const shortDate = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const dayCount = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
export const errorText = (e, fallback) => e?.response?.data?.message || fallback;
