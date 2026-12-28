import axios from '../apiClient.js';

export const addTransaction = (payload, config) => axios.post('/api/transaction/addTransaction', payload, config);
