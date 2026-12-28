import axios from '../apiClient.js';

export const fetchAttendanceList = () => axios.get('/api/attendance/GetAttendanceList');
export const fetchAttendanceForDay = (dayISO) =>
  axios.get('/api/attendance/GetAttendanceList', {
    params: { from: `${dayISO}T00:00:00+05:30`, to: `${dayISO}T23:59:59+05:30` },
    cache: false,
  });
export const addAttendance = (payload) => axios.post('/api/attendance/addAttendance', payload);
