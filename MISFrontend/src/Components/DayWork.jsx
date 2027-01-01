import PropTypes from 'prop-types';
import { Box, ButtonBase, Chip, Stack, Typography } from '@mui/material';
import { shortDate } from '../utils/orderNo';

const GROUPS = [['fixed', 'Daily tasks'], ['task', 'Assigned tasks'], ['order', 'Orders'], ['design', 'Design board'], ['free', 'Design board: not assigned to anyone']];

const statusOf = ({ answer }) => {
  if (!answer) return ['To do', 'default'];
  if (answer.givenTo) return answer.done ? [`Done by ${answer.givenTo}`, 'success'] : [`Given to ${answer.givenTo}`, 'info'];
  return answer.done ? ['Complete', 'success'] : ['Pending', 'warning'];
};

/** A person's work in groups. With `onOpen` a row shows its state and opens on a tap. */
export default function DayWork({ work, onOpen, busy = false, action }) {
  return GROUPS.map(([kind, title]) => {
    const rows = work.filter((item) => (item.optional ? 'free' : item.kind) === kind);
    if (!rows.length) return null;
    return (
      <Box key={kind}>
        <Typography variant="subtitle2" color="text.secondary" mb={0.5}>{title} ({rows.length})</Typography>
        {rows.map((item) => {
          const [label, color] = statusOf(item);
          const due = item.due && !item.answer?.done && `${item.late ? 'Late, due' : 'Due'} ${shortDate(item.due)}`;
          const row = (
            <>
              <Box sx={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                <Typography fontWeight={700} sx={{ overflowWrap: 'anywhere', textDecoration: item.answer?.done ? 'line-through' : 'none' }}>{item.title}</Typography>
                <Typography variant="caption" component="p" color={item.late ? 'error' : 'text.secondary'} sx={{ overflowWrap: 'anywhere' }}>
                  {[item.from && `From ${item.from}`, item.detail, due, item.answer?.reason].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
              {onOpen && <Chip size="small" label={label} color={color} sx={{ maxWidth: '50%' }} />}
              {action?.(item)}
            </>
          );
          return onOpen ? (
            <ButtonBase key={item.id} disabled={busy} onClick={() => onOpen(item)}
              sx={{ display: 'flex', width: '100%', gap: 1, p: 1.5, mb: 1, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>{row}</ButtonBase>
          ) : (
            <Stack key={item.id} direction="row" alignItems="flex-start" gap={1} sx={{ py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>{row}</Stack>
          );
        })}
      </Box>
    );
  });
}

DayWork.propTypes = { work: PropTypes.array.isRequired, onOpen: PropTypes.func, busy: PropTypes.bool, action: PropTypes.func };
