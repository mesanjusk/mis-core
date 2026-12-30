// The first two digits of a GSTIN are the state.
export const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha',
  22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala',
  33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh',
};
export const stateOfGstin = (gstin) => STATES[String(gstin).slice(0, 2)] || '';

// The address, tax and bank fields of a party, as the forms hold them.
export const EMPTY_DETAILS = { Alias: '', Address: '', State: '', Pincode: '', GSTIN: '', PAN: '', Bank: { Account_number: '', Ifsc: '', Bank_name: '', Branch: '' } };
export const detailsOf = (party) => Object.fromEntries(Object.entries(EMPTY_DETAILS).map(([k, empty]) => [k, k === 'Bank' ? { ...empty, ...Object.fromEntries(Object.keys(empty).map((f) => [f, party?.Bank?.[f] || ''])) } : party?.[k] || '']));
/** Only the ones that differ, so an approval shows exactly the change. */
export const changedDetails = (now, before) => Object.fromEntries(Object.keys(EMPTY_DETAILS).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(before[k])).map((k) => [k, now[k]]));
export const withoutDetails = (values) => Object.fromEntries(Object.entries(values).filter(([k]) => !(k in EMPTY_DETAILS)));
