import { useEffect, useState } from 'react';
import api from '../apiClient.js';

// Groups are recognised by what they are used for, not by their name, because
// staff can rename them on the Master Lists screen. The server sends the use;
// the name counts only where it did not.

/** One of our own cash, bank or UPI accounts. */
export const isBankAccount = (c) => (c?.Group_purpose ? c.Group_purpose === 'bank' : c?.Customer_group === 'Bank and Account');

/** A party of the groups Record Expense works with. */
export const isOfficeOrVendor = (c) => (c?.Group_purpose ? ['office_vendor', 'payable'].includes(c.Group_purpose) : c?.Customer_group === 'Office & Vendor');

/** The use of a customer group, from the list of groups. */
export const purposeOf = (groups, name) => (groups || []).find((g) => g.Customer_group === name)?.purpose || '';

/** The role a user works as, whatever their group is called. */
export const accessOf = (user) => String(user?.User_access || user?.User_group || '').trim();

/** Payment mode names from the list; nothing is added to it. */
export const paymentNames = (response) => {
  const rows = response?.data?.result || response?.data || [];
  return Array.isArray(rows) ? [...new Set(rows.map((m) => m?.Payment_name).filter(Boolean))] : [];
};

/** The names of a short list (work steps, vendor services, units). */
export function useListNames(kind) {
  const [names, setNames] = useState([]);
  useEffect(() => {
    let live = true;
    Promise.resolve(api.get(`/api/masters/names/${kind}`)).then((res) => { if (live && Array.isArray(res?.data?.result)) setNames(res.data.result); }).catch(() => {});
    return () => { live = false; };
  }, [kind]);
  return names;
}
