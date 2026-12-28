import axios from '../apiClient.js';

export const fetchPayments = () => axios.get('/api/payment_mode/GetPaymentList');
export const addPayment = (payload) => axios.post('/api/payment_mode/addPayment', payload);
