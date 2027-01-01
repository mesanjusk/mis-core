import axios from '../apiClient.js';

export const fetchUsers = () => axios.get('/api/users/GetUserList');
export const makeLoginLinks = (userUuids) => axios.post('/api/users/login-links', { userUuids });
export const openLoginLink = (token) => axios.post('/api/users/login-link', { token });
export const fetchOfficePcs = () => axios.get('/api/users/office-pcs');
export const addOfficePc = () => axios.post('/api/users/office-pcs');
export const signOutOfficePc = (userUuid) => axios.post(`/api/users/office-pcs/${userUuid}/sign-out`);
export const setOfficePcPeople = (pcUuid, userUuids) => axios.post(`/api/users/office-pcs/${pcUuid}/people`, { userUuids });
export const setFixedTasks = (userUuid, tasks) => axios.post(`/api/users/fixed-tasks/${userUuid}`, { tasks });
export const deleteUser = (userUuid) => axios.delete(`/api/users/DeleteUser/${userUuid}`);
