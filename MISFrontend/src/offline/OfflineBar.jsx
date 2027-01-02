import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { outboxEntries, removeEntry, tryAgain } from './outbox';
import { sendNow } from './start';
import { useOfflineState } from './status';

const time = (at) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const entries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** Its height on a wide screen; full-page forms start below it (Layout.jsx). */
export const OFFLINE_BAR_HEIGHT = 40;

/** The one line that matters most now, or null when all is well. */
export function barText({ online, showingSince, waiting, refused, sending }) {
  const parts = [];
  if (!online) parts.push('No internet.', showingSince ? `You see what was saved on ${time(showingSince)}.` : 'You can go on working.');
  else if (showingSince) parts.push('The internet is back. Reload to see the newest data and to make changes.');
  if (refused) parts.push(`${entries(refused)} not accepted.`);
  if (waiting) parts.push(`${entries(waiting)} ${sending ? 'being sent.' : 'on this device, not sent yet.'}`);
  if (!parts.length) return null;
  return { text: parts.join(' '), severity: refused ? 'error' : online ? 'info' : 'warning' };
}

function OutboxDialog({ open, onClose }) {
  const { waiting, refused, online, sending } = useOfflineState();
  const [list, setList] = useState([]);
  const [removing, setRemoving] = useState(null);

  useEffect(() => {
    if (open) outboxEntries().then(setList).catch(() => setList([]));
  }, [open, waiting, refused]);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Entries on this device</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          These are not in MIS yet. They are sent by themselves when the internet is back. Do not enter them again.
        </Typography>
        <Stack spacing={1}>
          {list.map((entry) => (
            <Box key={entry.id} sx={{ border: '1px solid', borderColor: entry.error ? 'error.main' : 'divider', borderRadius: 2, p: 1.25 }}>
              <Typography variant="body2" fontWeight={600}>{entry.label}</Typography>
              <Typography variant="caption" color="text.secondary">Entered {time(entry.at)}</Typography>
              {entry.error ? <Typography variant="body2" color="error.main">{entry.error}</Typography> : null}
              <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
                {entry.error ? <Button size="small" disabled={!online} onClick={() => tryAgain(entry).then(sendNow)}>Send again</Button> : null}
                {removing === entry.id ? (
                  <>
                    <Button size="small" color="error" variant="contained" disabled={sending} onClick={() => removeEntry(entry.id)}>Yes, remove it</Button>
                    <Button size="small" onClick={() => setRemoving(null)}>Keep it</Button>
                  </>
                ) : <Button size="small" color="error" onClick={() => setRemoving(entry.id)}>Remove</Button>}
              </Stack>
            </Box>
          ))}
          {!list.length ? <Typography variant="body2">Everything is sent.</Typography> : null}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** Above every page, only when there is something to say. */
export default function OfflineBar() {
  const state = useOfflineState();
  const [open, setOpen] = useState(false);
  const bar = barText(state);

  return (
    <>
      {bar ? (
        <Alert
          severity={bar.severity}
          sx={{
            borderRadius: 0, py: 0, flexShrink: 0, alignItems: 'center', height: { md: OFFLINE_BAR_HEIGHT },
            '& .MuiAlert-message': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: { md: 'nowrap' } },
            '& .MuiAlert-action': { pt: 0, alignItems: 'center' },
          }}
          action={(
            <Stack direction="row" spacing={0.5}>
              {state.waiting || state.refused ? <Button color="inherit" size="small" onClick={() => setOpen(true)}>Show</Button> : null}
              {state.online && state.showingSince ? <Button color="inherit" size="small" onClick={() => window.location.reload()}>Reload</Button> : null}
            </Stack>
          )}
        >
          {bar.text}
        </Alert>
      ) : null}
      <OutboxDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
