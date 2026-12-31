import axios from '../apiClient.js';

export const fetchUsers = () => axios.get('/api/users/GetUserList');
export const makeLoginLinks = (userUuids) => axios.post('/api/users/login-links', { userUuids });
export const openLoginLink = (token) => axios.post('/api/users/login-link', { token });
export const deleteUser = (userUuid) => axios.delete(`/api/users/DeleteUser/${userUuid}`);
