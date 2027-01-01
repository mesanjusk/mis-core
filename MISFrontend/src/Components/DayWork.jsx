import PropTypes from 'prop-types';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { shortDate } from '../utils/orderNo';

const GROUPS = [['fixed', 'Daily tasks'], ['task', 'Assigned tasks'], ['order', 'Orders']];

/**
 * A person's open work in groups. With `onAnswer` each row asks for its answer:
 * complete, or pending and one of the reasons. Nothing is typed.
 */
export default function DayWork({ work, reasons = [], answers = {}, onAnswer, busy = false, action }) {
  return GROUPS.map(([kind, title]) => {
    const rows = work.filter((item) => item.kind === kind);
    if (!rows.length) return null;
    return (
      <Box key={kind}>
        <Typography variant="subtitle2" color="text.secondary">{title} ({rows.length})</Typography>
        {rows.map((item) => {
          const answer = answers[item.id];
          return (
            <Box key={item.id} role="group" aria-label={item.title} sx={{ py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>{item.title}</Typography>
                  <Typography variant="caption" component="p" color={item.late ? 'error' : 'text.secondary'} sx={{ overflowWrap: 'anywhere' }}>
                    {[item.detail, item.due && `${item.late ? 'Late, due' : 'Due'} ${shortDate(item.due)}`].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                {action?.(item)}
              </Stack>
              {onAnswer && (
                <>
                  <Stack direction="row" gap={1} mt={0.75}>
                    <Button fullWidth color="success" disabled={busy} aria-pressed={answer?.done === true} variant={answer?.done ? 'contained' : 'outlined'}
                      onClick={() => onAnswer(item.id, { done: true })}>Complete</Button>
                    <Button fullWidth color="warning" disabled={busy} aria-pressed={answer?.done === false} variant={answer?.done === false ? 'contained' : 'outlined'}
                      onClick={() => onAnswer(item.id, { done: false, reason: answer?.reason || '' })}>Pending</Button>
                  </Stack>
                  {answer?.done === false && (
                    <Stack direction="row" flexWrap="wrap" gap={0.75} mt={1}>
                      {!answer.reason && <Typography variant="caption" color="warning.dark" sx={{ width: '100%' }}>Choose the reason:</Typography>}
                      {reasons.map((reason) => (
                        <Chip key={reason} label={reason} disabled={busy} color={answer.reason === reason ? 'warning' : 'default'} variant={answer.reason === reason ? 'filled' : 'outlined'}
                          aria-pressed={answer.reason === reason} onClick={() => onAnswer(item.id, { done: false, reason })} />
                      ))}
                    </Stack>
                  )}
                </>
              )}
            </Box>
          );
        })}
      </Box>
    );
  });
}

DayWork.propTypes = {
  work: PropTypes.array.isRequired, reasons: PropTypes.array, answers: PropTypes.object,
  onAnswer: PropTypes.func, busy: PropTypes.bool, action: PropTypes.func,
};
