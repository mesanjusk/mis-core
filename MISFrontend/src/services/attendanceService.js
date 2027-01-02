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
// Reading a page can take a minute or two.
const slow = { timeout: 180000 };
export const readDayBook = (code, id, photo) => {
  const form = new FormData();
  form.append('code', code);
  form.append('id', id);
  form.append('file', photo);
  return axios.post('/api/attendance/qr/daybook/read', form, { ...slow, headers: { 'Content-Type': 'multipart/form-data' } });
};
export const saveDayBook = (code, id, page) => axios.post('/api/attendance/qr/daybook/save', { code, id, ...page }, slow);
export const fetchPcWork = () => axios.get('/api/attendance/pc-work', { cache: false });
