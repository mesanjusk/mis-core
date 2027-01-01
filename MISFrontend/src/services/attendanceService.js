import axios from '../apiClient.js';

export const fetchAttendanceList = () => axios.get('/api/attendance/GetAttendanceList');
export const fetchAttendanceForDay = (dayISO) =>
  axios.get('/api/attendance/GetAttendanceList', {
    params: { from: `${dayISO}T00:00:00+05:30`, to: `${dayISO}T23:59:59+05:30` },
    cache: false,
  });
export const fetchQrCode = () => axios.get('/api/attendance/qr/code', { cache: false });
export const createQrCode = () => axios.post('/api/attendance/qr/code');
export const fetchQrToday = (code) => axios.post('/api/attendance/qr/today', { code });
export const markByQr = (code, type) => axios.post('/api/attendance/qr/mark', { code, type });
export const answerWork = (code, answer) => axios.post('/api/attendance/qr/work', { code, ...answer });
export const fetchPcWork = () => axios.get('/api/attendance/pc-work', { cache: false });
