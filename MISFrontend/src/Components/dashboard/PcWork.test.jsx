import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import axios from '../../apiClient';
import PcWork from './PcWork';

vi.mock('../../apiClient', () => ({ default: { get: vi.fn(), put: vi.fn() } }));

it('shows the people of the PC with their work, and completes a task', async () => {
  const work = [{ id: 'task:7', kind: 'task', title: 'Call the vendor' }, { id: 'order:9', kind: 'order', title: '12 · Asha Stores' }];
  axios.get.mockResolvedValueOnce({ data: { result: [{ uuid: 'u1', name: 'Ramesh', day: 'In', work }] } })
    .mockResolvedValue({ data: { result: [{ uuid: 'u1', name: 'Ramesh', day: 'In', work: [work[1]] }] } });
  axios.put.mockResolvedValue({});
  render(<MemoryRouter><PcWork /></MemoryRouter>);
  expect(await screen.findByText('Ramesh (2)')).toBeTruthy();
  expect(screen.getByText('Day started')).toBeTruthy();
  fireEvent.click(screen.getByText('Complete'));
  await waitFor(() => expect(screen.getByText('Ramesh (1)')).toBeTruthy());
  expect(axios.put).toHaveBeenCalledWith('/api/usertasks/update/7', { Status: 'Completed' });
});
