import axios from '../apiClient.js';

export const fetchPayments = () => axios.get('/api/payment_mode/GetPaymentList');
