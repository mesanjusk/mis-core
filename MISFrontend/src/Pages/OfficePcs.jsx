import { useCallback, useEffect, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import toast from 'react-hot-toast';

import { ROUTES } from '../constants/routes';
import { addOfficePc, fetchOfficePcs, fetchUsers, makeLoginLinks, setOfficePcPeople, signOutOfficePc } from '../services/userService';

const linkOf = (token) => `${window.location.origin}${ROUTES.PC_LINK}#${token}`;
const when = (date) => new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** The office computers the MIS opens on, each signed in once by its own link. */
export default function OfficePcs() {
  const [pcs, setPcs] = useState(null);
  const [links, setLinks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [staff, setStaff] = useState([]);

  const load = useCallback(async () => {
    const [list, users] = await Promise.all([fetchOfficePcs(), fetchUsers()]);
    setStaff((users.data.result || []).filter((user) => !user.Office_pc));
    setPcs(list.data.result);
  }, []);
  const run = useCallback(async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err?.response?.data?.message || 'No connection to the MIS. Please try again.');
    } finally {
      setBusy(false);
    }
  }, [load]);

  useEffect(() => { run(async () => {}); }, [run]);

  const makeLink = (uuid) => run(async () => {
    const { data } = await makeLoginLinks([uuid]);
    setLinks((old) => ({ ...old, [uuid]: linkOf(data.links[0].token) }));
  });
  const add = () => run(async () => { await addOfficePc(); });
  const signOut = (pc) => {
    if (!window.confirm(`Close the MIS on ${pc.User_name}? It needs a new link to open again.`)) return;
    run(async () => {
      await signOutOfficePc(pc.User_uuid);
      setLinks((old) => ({ ...old, [pc.User_uuid]: '' }));
    });
  };
  const copy = async (pc) => {
    try {
      await navigator.clipboard.writeText(links[pc.User_uuid]);
      toast.success(`Link of ${pc.User_name} copied.`);
    } catch {
      toast.error('Could not copy the link.');
    }
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 640, mx: 'auto', p: 2 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h6" fontWeight={800}>Office PCs</Typography>
        <Button variant="contained" disabled={busy || !pcs} onClick={add}>Add a PC</Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Staff can use the MIS only on these PCs, without a password. Make a link and open it once in the browser of that PC; it then stays signed in.
      </Typography>
      <Alert severity="warning">
        A link works one time, for 7 days, and opens the MIS wherever it is opened first. Open it on the PC yourself; do not send it to staff.
      </Alert>
      {error && <Alert severity="error">{error}</Alert>}
      {pcs && !pcs.length && <Typography color="text.secondary">No PC yet. Press “Add a PC”.</Typography>}
      {pcs?.map((pc) => (
        <Paper key={pc.User_uuid} variant="outlined" sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
            <Box flex={1} minWidth={160}>
              <Typography fontWeight={700}>{pc.User_name}</Typography>
              <Typography variant="caption" color="text.secondary">
                {pc.Office_pc_since ? `Signed in since ${when(pc.Office_pc_since)}` : 'Not signed in'}
              </Typography>
            </Box>
            {pc.Office_pc_since && <Button size="small" color="error" disabled={busy} onClick={() => signOut(pc)}>Sign out</Button>}
            <Button size="small" variant="outlined" disabled={busy} onClick={() => makeLink(pc.User_uuid)}>{links[pc.User_uuid] ? 'Make a new link' : 'Make link'}</Button>
          </Stack>
          <Autocomplete multiple size="small" sx={{ mt: 1.5 }} disabled={busy} options={staff} getOptionLabel={(user) => user.User_name}
            isOptionEqualToValue={(a, b) => a.User_uuid === b.User_uuid} disableCloseOnSelect
            value={staff.filter((user) => pc.Pc_users?.includes(user.User_uuid))}
            onChange={(_, users) => run(async () => { await setOfficePcPeople(pc.User_uuid, users.map((user) => user.User_uuid)); })}
            renderInput={(props) => <TextField {...props} label={`Who works on ${pc.User_name}`} helperText="Their pending work is shown on this PC." />} />
          {links[pc.User_uuid] && (
            <Stack direction="row" spacing={1} mt={1.5}>
              <TextField size="small" fullWidth value={links[pc.User_uuid]} inputProps={{ readOnly: true, 'aria-label': `Link of ${pc.User_name}` }} onFocus={(e) => e.target.select()} />
              <Button onClick={() => copy(pc)}>Copy</Button>
            </Stack>
          )}
        </Paper>
      ))}
    </Stack>
  );
}
