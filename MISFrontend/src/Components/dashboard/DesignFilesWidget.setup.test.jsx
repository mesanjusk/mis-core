import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { get, auth } = vi.hoisted(() => ({ get: vi.fn(), auth: { userName: 'Asha', isAdmin: true } }));
vi.mock('../../apiClient', () => ({ default: { get } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
import DesignFilesWidget from './DesignFilesWidget';

const open = (config, isAdmin = true) => {
  auth.isAdmin = isAdmin;
  get.mockImplementation(async (url) => ({ data: url.includes('config-check') ? config : url.includes('client-folders') ? { configured: true, officeMissing: true, folders: [{ id: 'a', name: 'Acme' }], files: [] } : {} }));
  render(<MemoryRouter><DesignFilesWidget /></MemoryRouter>);
};

it('sends an admin of the new MIS to Test and go live', async () => {
  open({ configured: false, ownFolders: true });
  expect(await screen.findByRole('link', { name: 'Set up Google Drive' })).toHaveAttribute('href', '/admin/go-live');
  expect(screen.queryByText('DRIVE_DAILY_FOLDER_ID')).not.toBeInTheDocument();
});

it('tells other staff to ask the admin', async () => {
  open({ configured: false, ownFolders: true }, false);
  expect(await screen.findByText(/ask the admin/)).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('names the server setting where the folders come from it', async () => {
  open({ configured: false, ownFolders: false });
  expect(await screen.findByText('DRIVE_DAILY_FOLDER_ID')).toBeInTheDocument();
});

it('tells the admin when the files of 0 Today are not shown, and where to add the folder', async () => {
  open({ configured: true, ownFolders: true, officeFolderMissing: true });
  expect(await screen.findByRole('link', { name: 'Add the folder' })).toHaveAttribute('href', '/admin/drive-sync');
});

it('tells the admin where to add the office 3 Clients folder', async () => {
  open({ configured: true, archiveConfigured: true, ownFolders: true });
  fireEvent.click(await screen.findByText('3 Clients'));
  expect(await screen.findByText('Acme')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Add the folder' })).toHaveAttribute('href', '/admin/drive-sync');
});
