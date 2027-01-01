import { useEffect, useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import toast from 'react-hot-toast';

import { ROUTES } from '../constants/routes';
import { fetchUsers, makeLoginLinks } from '../services/userService';

const linkOf = ({ token }) => `${window.location.origin}${ROUTES.LOGIN_LINK}#${token}`;

const whatsappUrl = (link) => {
  const digits = String(link.mobile || '').replace(/\D/g, '');
  const text = `Hello ${link.name}, open this link once on your own phone for attendance. After that, just scan the QR in the office.\n${linkOf(link)}\nThe link works one time only. Do not forward it.`;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`;
};

/** One-time login links, one per person, for the super admin to send out. */
export default function StaffLoginLinks() {
  const [users, setUsers] = useState([]);
  const [links, setLinks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchUsers()
      .then(({ data }) => setUsers(data.result.filter((user) => !user.Office_pc).sort((a, b) => a.User_name.localeCompare(b.User_name))))
      .catch(() => setError('Could not load the users.'));
  }, []);

  const make = async (userUuids) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await makeLoginLinks(userUuids);
      setLinks((old) => ({ ...old, ...Object.fromEntries(data.links.map((link) => [link.userUuid, link])) }));
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not make the links.');
    } finally {
      setBusy(false);
    }
  };

  const makeAll = () => {
    if (window.confirm('Make a new link for every user? Links sent before and not used yet will stop working.')) {
      make(users.map((user) => user.User_uuid));
    }
  };

  const copy = async (link) => {
    try {
      await navigator.clipboard.writeText(linkOf(link));
      toast.success(`Link of ${link.name} copied.`);
    } catch {
      toast.error('Could not copy the link.');
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
          <Typography fontWeight={800}>Attendance links for staff</Typography>
          <Button size="small" variant="contained" disabled={busy || !users.length} onClick={makeAll}>Make links for all</Button>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          Each person opens their link once on their own phone. After that they can only scan the QR and mark their own attendance; the rest of the MIS stays closed. A link works one time, for 7 days.
        </Typography>
        <Alert severity="warning">
          Whoever opens a link first can mark attendance as that person. Send each link only to its own person.
        </Alert>
        {error && <Alert severity="error">{error}</Alert>}
        {users.map((user) => {
          const link = links[user.User_uuid];
          return (
            <Stack key={user.User_uuid} direction="row" alignItems="center" spacing={1}>
              <Box flex={1} minWidth={0}>
                <Typography noWrap>{user.User_name}</Typography>
                <Typography variant="caption" color="text.secondary">{user.User_group}</Typography>
              </Box>
              {link ? (
                <>
                  <Button size="small" onClick={() => copy(link)}>Copy</Button>
                  <Button size="small" variant="outlined" color="success" href={whatsappUrl(link)} target="_blank" rel="noopener noreferrer">WhatsApp</Button>
                </>
              ) : (
                <Button size="small" disabled={busy} onClick={() => make([user.User_uuid])}>Make link</Button>
              )}
            </Stack>
          );
        })}
      </Stack>
    </Paper>
  );
}
