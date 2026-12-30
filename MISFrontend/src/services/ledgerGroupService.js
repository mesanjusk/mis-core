import api from '../apiClient.js';

const BASE = '/api/ledger-groups';
const one = (id) => `${BASE}/${encodeURIComponent(id)}`;

// Never from the short cache: another person may have changed the groups.
export const fetchGroupTree = () => api.get(`${BASE}/tree`, { cache: false });
export const fetchGroupList = (params) => api.get(BASE, { params, cache: false });
export const createGroup = (body) => api.post(BASE, body);
export const updateGroup = (id, body) => api.put(one(id), body);
export const setGroupStatus = (id, isActive) => api.patch(`${one(id)}/status`, { is_active: isActive });
export const deleteGroup = (id) => api.delete(one(id));
export const enableExtendedGroups = () => api.post(`${BASE}/extended-template`);
export const fetchLedgerMapping = () => api.get(`${BASE}/ledger-mapping`, { cache: false });
export const applyLedgerMapping = () => api.put(`${BASE}/ledger-mapping`);
export const assignLedgerGroup = (ledgerId, groupId) => api.patch(`${BASE}/ledgers/${encodeURIComponent(ledgerId)}`, { ledger_group_id: groupId });
