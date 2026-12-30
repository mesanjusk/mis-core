/** Today in India as YYYY-MM-DD, whatever the clock zone of the device. */
export const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
