import PropTypes from 'prop-types';
import { Box, ButtonBase, Chip, Typography } from '@mui/material';
import { STAGE_LABELS, LEGACY_STAGE_LABELS } from '../../constants/orderStages';
import { shortDate } from '../../utils/orderNo';

const stageOf = (task) => STAGE_LABELS[task.stage] || LEGACY_STAGE_LABELS[task.stage] || task.task || 'Other';

/** Pending orders, late ones first. A row opens its order. */
export default function PendingOrders({ tasks, onOpen, showPerson = false }) {
  const rows = [...tasks].sort((a, b) => Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)));
  return (
    <Box>
      {rows.map((task) => (
        <ButtonBase key={task.orderId} onClick={() => onOpen(task.orderId)}
          sx={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 1, px: 1, py: 0.9, textAlign: 'left', borderBottom: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: 'action.hover' } }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" fontWeight={700} noWrap>{[task.orderNumber, task.customerName || task.sourceFile].filter(Boolean).join(' · ') || 'Order'}</Typography>
            <Typography variant="caption" color="text.secondary" component="p" noWrap>
              {[showPerson && task.assignedTo, task.description, task.dueDate && `Due ${shortDate(task.dueDate)}`].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
            {task.doneBy && <Chip size="small" color="success" label={`${task.doneBy} finished`} />}
            {task.overdue && <Chip size="small" color="error" variant="outlined" label="Late" />}
            <Chip size="small" label={stageOf(task)} sx={{ bgcolor: 'primary.main', color: 'primary.contrastText' }} />
          </Box>
        </ButtonBase>
      ))}
    </Box>
  );
}

PendingOrders.propTypes = { tasks: PropTypes.array.isRequired, onOpen: PropTypes.func.isRequired, showPerson: PropTypes.bool };
