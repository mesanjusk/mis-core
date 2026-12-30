import PropTypes from 'prop-types';
import { Box, Chip, IconButton, Paper, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import EmptyState from '../EmptyState';
import { visibleRows } from './groupModel';

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** All groups as a tree. The rows are a flat list with a depth, so any depth works. */
export default function GroupTree({ rows, open, onToggle, search, actions }) {
  const shown = visibleRows(rows, open, search);
  const searching = Boolean(search.trim());
  if (!shown.length) return <EmptyState message="No group matches the search." />;
  return (
    <Paper variant="outlined" role="tree" aria-label="Ledger groups" sx={{ borderRadius: 2, overflowX: 'auto' }}>
      {shown.map((r) => {
        const expanded = searching || open.has(r.id);
        return (
          <Box key={r.id} role="treeitem" aria-level={r.depth + 1} aria-expanded={r.child_count ? expanded : undefined} aria-label={r.group_name}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.5, pr: 1, pl: `${8 + Math.min(r.depth, 12) * 22}px`, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 }, '&:hover': { bgcolor: 'action.hover' }, opacity: r.is_active ? 1 : 0.6 }}>
            {r.child_count
              ? <IconButton size="small" disabled={searching} aria-label={`${expanded ? 'Close' : 'Open'} ${r.group_name}`} onClick={() => onToggle(r.id)}>{expanded ? <ExpandMoreRoundedIcon fontSize="small" /> : <ChevronRightRoundedIcon fontSize="small" />}</IconButton>
              : <Box sx={{ width: 30, flexShrink: 0 }} />}
            <Box sx={{ flex: 1, minWidth: 130 }}>
              <Typography variant="body2" component="span" sx={{ fontWeight: r.depth === 0 || r.match ? 700 : 500, ...(r.match ? { bgcolor: 'action.selected', px: 0.5, borderRadius: 0.5 } : {}) }}>{r.group_name}</Typography>
              {r.is_system_defined && <LockOutlinedIcon titleAccess="Group of MIS" sx={{ fontSize: 13, ml: 0.75, verticalAlign: 'middle', color: 'text.disabled' }} />}
              {!r.is_active && <Chip size="small" label="Inactive" sx={{ ml: 0.75, height: 18 }} />}
              <Typography variant="caption" color="text.secondary" component="div">
                {[r.group_code, r.alias, r.child_count ? count(r.child_count, 'subgroup') : '', r.ledger_count ? count(r.ledger_count, 'ledger') : ''].filter(Boolean).join(' · ')}
              </Typography>
            </Box>
            <Box sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{actions(r)}</Box>
          </Box>
        );
      })}
    </Paper>
  );
}
GroupTree.propTypes = { rows: PropTypes.array.isRequired, open: PropTypes.instanceOf(Set).isRequired, onToggle: PropTypes.func.isRequired, search: PropTypes.string.isRequired, actions: PropTypes.func.isRequired };
