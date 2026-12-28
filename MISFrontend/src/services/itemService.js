import axios from '../apiClient.js';

export const fetchItems = () => axios.get('/api/items/GetItemList');
export const fetchItemGroups = () => axios.get('/api/itemgroup/GetItemgroupList');
