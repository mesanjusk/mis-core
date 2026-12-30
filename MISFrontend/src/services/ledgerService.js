import api from '../apiClient.js';
import { fetchCustomers } from './customerService.js';

export const fetchLedgerForm = () => api.get('/api/ledgers/form', { cache: false });
export const createLedger = (body) => api.post('/api/ledgers', body);

const key = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The accounts a person can enter money against (rent, salary, furniture), in the
 * shape of a party, for the lists that offer both. Accounts MIS posts to by
 * itself are left out, and those of a party that is listed already.
 */
export function accountsAsParties(accounts, parties) {
  const taken = new Set((parties || []).map((p) => key(p.Customer_name)));
  return (accounts || [])
    .filter((a) => a.Account_uuid && a.Ledger_group_uuid && !a.Is_archived && !a.Is_system && !taken.has(key(a.Account_name)))
    .map((a) => ({ Customer_uuid: a.Account_uuid, Customer_name: a.Account_name, Customer_group: a.Ledger_group_name || '', Ledger_kind: 'account' }));
}

/** Parties and other ledgers in one list. Without the right to see accounts: the parties. */
export async function fetchLedgers() {
  const [parties, accounts] = await Promise.all([
    fetchCustomers().then((res) => (res.data?.success ? res.data.result || [] : [])),
    Promise.resolve(api.get('/api/accounts')).then((res) => res?.data?.accounts || []).catch(() => []),
  ]);
  return [...parties, ...accountsAsParties(accounts, parties)];
}
