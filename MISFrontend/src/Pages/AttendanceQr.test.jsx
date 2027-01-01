import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import AttendanceQr from './AttendanceQr';

vi.mock('../services/attendanceService', () => ({ fetchQrCode: vi.fn(async () => ({ data: { code: 'abc' } })), createQrCode: vi.fn() }));
vi.mock('../Components/StaffLoginLinks', () => ({ default: () => null }));

it('copies the same address the QR opens', async () => {
  const writeText = vi.fn().mockResolvedValue();
  vi.stubGlobal('navigator', { ...navigator, userAgent: navigator.userAgent, clipboard: { writeText } });
  render(<AttendanceQr />);
  fireEvent.click(await screen.findByText('Copy attendance link'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/scan-attendance?code=abc`));
  vi.unstubAllGlobals();
});
