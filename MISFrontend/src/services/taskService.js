import axios from '../apiClient.js';

const CLOSED_STATUSES = new Set(['completed', 'done', 'closed', 'cancelled', 'canceled']);

/** Tasks that still need someone to do them. */
export const isOpenTask = (task) => !CLOSED_STATUSES.has(String(task?.Status || '').trim().toLowerCase());

export const isOverdueTask = (task) =>
  isOpenTask(task) && Boolean(task?.Deadline) && new Date(task.Deadline).getTime() < Date.now();

/** Every task with a name. The API answers 404 when there are none at all. */
export async function fetchUsertasks() {
  try {
    const { data } = await axios.get('/api/usertasks/GetUsertaskList', { cache: false });
    return data?.result || [];
  } catch (error) {
    if (error.response?.status === 404) return [];
    throw error;
  }
}

export const addUsertask = (payload) => axios.post('/api/usertasks/addUsertask', payload);
export const completeUsertask = (id) => axios.put(`/api/usertasks/update/${id}`, { Status: 'Completed' });
