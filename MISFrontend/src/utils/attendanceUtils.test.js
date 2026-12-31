import { expect, it, vi } from 'vitest';
import { processAttendanceDataRange } from './attendanceUtils';

vi.mock('../apiClient.js', () => ({ default: {} }));

const day = (source, entries) => processAttendanceDataRange(
  [{ Date: '2026-08-31T00:00:00.000Z', Employee_uuid: 'e1', source, User: entries.map(([Type, Time]) => ({ Type, Time })) }],
  { e1: { uuid: 'e1', name: 'Ramesh' } }, '2026-08-31', '2026-08-31'
)[0];

it('takes lunch off the hours and names the QR as the source', () => {
  const row = day('qr', [['In', '09:30:00'], ['Lunch Out', '13:00:00'], ['Lunch In', '14:00:00'], ['Out', '18:30:00']]);
  expect(row).toMatchObject({ Break: '13:00:00', Start: '14:00:00', TotalHours: '8.00', Source: 'QR' });
});

it('still reads the older Break and Start marks', () => {
  const row = day('whatsapp', [['In', '09:30 AM'], ['Break', '01:00 PM'], ['Start', '01:30 PM'], ['Out', '06:30 PM']]);
  expect(row).toMatchObject({ TotalHours: '8.50', Source: 'WhatsApp' });
});
