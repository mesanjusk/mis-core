import PropTypes from 'prop-types';
import { Box, Button, IconButton, TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { amountOf, bankNoOf, isComplete, isEmpty } from '../../utils/diaryRows';

/** One line of a day book page, to check and correct. */
export default function EntryRow({ row, number, marked, onChange, onRemove }) {
  const set = (field) => (event) => onChange({ [field]: event.target.value });
  const incomplete = !isEmpty(row) && !isComplete(row);
  return (
    <Box
      role="group"
      aria-label={`Entry ${number}`}
      sx={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, p: 1, borderRadius: 2, border: '1px solid',
        borderColor: incomplete ? 'error.main' : row.unsure || marked ? 'warning.main' : 'divider',
        bgcolor: incomplete ? 'error.50' : row.unsure || marked ? 'warning.50' : 'background.paper',
      }}
    >
      <TextField label="Name or purpose" size="small" value={row.party} onChange={set('party')} error={incomplete && !String(row.party).trim()} sx={{ flex: '2 1 170px' }} />
      <TextField
        label="Amount" size="small" value={row.amount} onChange={set('amount')} inputProps={{ inputMode: 'decimal' }}
        error={Boolean(String(row.amount).trim()) && amountOf(row.amount) === null} sx={{ flex: '1 1 95px', maxWidth: 150 }}
      />
      <ToggleButtonGroup exclusive size="small" value={row.direction || null} onChange={(_, value) => value && onChange({ direction: value })} aria-label="Received or paid">
        <ToggleButton value="in" color="success" sx={{ textTransform: 'none', px: 1.25 }}>Received</ToggleButton>
        <ToggleButton value="out" color="error" sx={{ textTransform: 'none', px: 1.25 }}>Paid</ToggleButton>
      </ToggleButtonGroup>
      <ToggleButtonGroup
        exclusive size="small" value={row.book === 'bank' ? `bank${bankNoOf(row)}` : 'cash'} aria-label="Cash or bank"
        onChange={(_, value) => value && onChange(value === 'cash' ? { book: 'cash', mode: 'cash' } : { book: 'bank', bank_no: value === 'bank2' ? 2 : 1, mode: row.mode === 'cash' ? 'bank' : row.mode })}
      >
        <ToggleButton value="cash" sx={{ textTransform: 'none', px: 1.25 }}>Cash</ToggleButton>
        <ToggleButton value="bank1" color="info" sx={{ textTransform: 'none', px: 1.25 }}>Bank 1</ToggleButton>
        <ToggleButton value="bank2" color="secondary" sx={{ textTransform: 'none', px: 1.25 }}>Bank 2</ToggleButton>
      </ToggleButtonGroup>
      <TextField label="Note" size="small" value={row.notes} onChange={set('notes')} sx={{ flex: '1 1 110px' }} />
      {row.unsure && !incomplete && (
        <Button size="small" color="warning" onClick={() => onChange({ unsure: false })} sx={{ textTransform: 'none' }}>Hard to read. Correct?</Button>
      )}
      <Tooltip title="Remove this line">
        <IconButton size="small" onClick={onRemove} aria-label={`Remove entry ${number}`}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
      </Tooltip>
    </Box>
  );
}

EntryRow.propTypes = {
  row: PropTypes.object.isRequired, number: PropTypes.number.isRequired, marked: PropTypes.bool,
  onChange: PropTypes.func.isRequired, onRemove: PropTypes.func.isRequired,
};
