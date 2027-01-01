import { Alert, Box, Button, Typography } from '@mui/material';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const SHOWN = 5;

/** Where a statement does not add up, before it is saved. */
export default function StatementCheck({ check, message, busy, onSave }) {
  const { breaks = [], unread = [] } = check || {};
  return (
    <Alert severity="error" sx={{ borderRadius: 2, '& .MuiAlert-message': { minWidth: 0, width: '100%' } }}>
      <Typography variant="body2" fontWeight={700}>{message}</Typography>
      {breaks.length > 0 && (
        <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
          {breaks.slice(0, SHOWN).map((gap, index) => (
            <li key={index}>
              <Typography variant="body2">
                At {day(gap.date)}, {money(gap.amount)} ({gap.description || 'no description'}): the balance is {money(Math.abs(gap.difference))} {gap.difference > 0 ? 'more' : 'less'} than it should be. A row just before it may be missing.
              </Typography>
            </li>
          ))}
          {breaks.length > SHOWN && <li><Typography variant="body2">And {breaks.length - SHOWN} more places.</Typography></li>}
        </Box>
      )}
      {unread.length > 0 && (
        <>
          <Typography variant="body2" sx={{ mt: 0.5 }}>{unread.length === 1 ? 'This line' : `These ${unread.length} lines`} could not be read for certain:</Typography>
          {unread.slice(0, SHOWN).map((line, index) => (
            <Typography key={index} variant="caption" component="div" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{line}</Typography>
          ))}
          {unread.length > SHOWN && <Typography variant="caption">And {unread.length - SHOWN} more.</Typography>}
        </>
      )}
      <Typography variant="body2" sx={{ my: 1 }}>Copy the whole statement again and paste it. If you know why it differs, you can save the {check?.rows || 0} rows that were read.</Typography>
      <Button size="small" variant="outlined" color="error" onClick={onSave} disabled={busy}>Save anyway</Button>
    </Alert>
  );
}
