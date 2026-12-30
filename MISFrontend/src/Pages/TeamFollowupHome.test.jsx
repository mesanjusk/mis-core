import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import TeamFollowupHome from './TeamFollowupHome';

const auth = vi.hoisted(() => ({ userName: 'Priya', userGroup: 'Admin User', permissions: {} }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../Components/dashboard/PendingByAssignedWidget', () => ({ default: () => <div>Pending orders content</div> }));
vi.mock('../Components/dashboard/WorkflowTeam', () => ({ default: () => <div>Team content</div> }));
vi.mock('./PrintSent', () => ({ default: () => <div>Print Sent content</div> }));
vi.mock('./PrintGmailSettings', () => ({ default: ({ connectionResult }) => <div>Gmail settings {connectionResult}</div> }));
vi.mock('./userTask', () => ({ default: () => <div>My tasks content</div> }));

beforeEach(() => { auth.userGroup = 'Admin User'; auth.permissions = {}; });

it('opens an admin on Pending Orders and switches views', async () => {
  render(<TeamFollowupHome />);
  expect(await screen.findByText('Pending orders content')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Team' }));
  expect(await screen.findByText('Team content')).toBeInTheDocument();
  expect(screen.queryByText('Pending orders content')).not.toBeInTheDocument();
});

it('limits staff to their own tasks', async () => {
  auth.userGroup = 'Designer';
  render(<TeamFollowupHome />);
  expect(await screen.findByText('My tasks content')).toBeInTheDocument();
  for (const name of ['Pending Orders', 'Team', 'Print Settings']) {
    expect(screen.queryByRole('tab', { name })).not.toBeInTheDocument();
  }
});

it('returns to the print settings after connecting Gmail', async () => {
  render(<TeamFollowupHome gmailConnectionResult="connected" />);
  expect(await screen.findByText('Gmail settings connected')).toBeInTheDocument();
});

it('hides print settings from an admin without email rights', async () => {
  auth.permissions = { canUseEmail: false };
  render(<TeamFollowupHome />);
  await screen.findByText('Pending orders content');
  expect(screen.queryByRole('tab', { name: 'Print Settings' })).not.toBeInTheDocument();
});

it('opens the view a link asks for, again on every visit', async () => {
  const { rerender } = render(<TeamFollowupHome openView={{ id: 'mine' }} />);
  expect(await screen.findByText('My tasks content')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Team' }));
  rerender(<TeamFollowupHome openView={{ id: 'mine' }} />);
  expect(await screen.findByText('My tasks content')).toBeInTheDocument();
});
