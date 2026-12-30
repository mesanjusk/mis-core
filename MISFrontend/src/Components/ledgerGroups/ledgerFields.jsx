import PropTypes from 'prop-types';
import { Autocomplete, MenuItem, TextField } from '@mui/material';
import { FieldRow } from '../ui/EditFormDialog';
import { STATES, stateOfGstin } from './partyDetails';

const upper = (value) => value.toUpperCase().replace(/\s/g, '');

/** Address and tax registration of a party. */
export function TaxAndAddress({ values, set }) {
  // The number holds the state and the PAN.
  const gstin = (value) => {
    const GSTIN = upper(value);
    set({ GSTIN, ...(GSTIN.length === 15 ? { PAN: GSTIN.slice(2, 12), ...(stateOfGstin(GSTIN) ? { State: stateOfGstin(GSTIN) } : {}) } : {}) });
  };
  return (
    <>
      <FieldRow>
        <TextField size="small" label="GSTIN" value={values.GSTIN} inputProps={{ maxLength: 15 }} onChange={(e) => gstin(e.target.value)} helperText="Fills in the PAN and the state" />
        <TextField size="small" label="PAN" value={values.PAN} inputProps={{ maxLength: 10 }} onChange={(e) => set({ PAN: upper(e.target.value) })} />
      </FieldRow>
      <TextField size="small" label="Address" value={values.Address} multiline inputProps={{ maxLength: 300 }} onChange={(e) => set({ Address: e.target.value })} />
      <FieldRow>
        <TextField size="small" select label="State" value={values.State} onChange={(e) => set({ State: e.target.value })}>
          <MenuItem value="">Not set</MenuItem>
          {[...new Set([...Object.values(STATES), values.State])].filter(Boolean).map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
        <TextField size="small" label="PIN code" value={values.Pincode} inputProps={{ maxLength: 6, inputMode: 'numeric' }} onChange={(e) => set({ Pincode: e.target.value.replace(/\D/g, '') })} />
      </FieldRow>
    </>
  );
}
TaxAndAddress.propTypes = { values: PropTypes.object.isRequired, set: PropTypes.func.isRequired };

export function BankFields({ value, onChange }) {
  const field = (key, label, change = (v) => v, maxLength = 100) => <TextField size="small" label={label} value={value[key]} inputProps={{ maxLength }} onChange={(e) => onChange({ ...value, [key]: change(e.target.value) })} />;
  return (
    <>
      <FieldRow>{field('Account_number', 'Account number', undefined, 34)}{field('Ifsc', 'IFSC', upper, 11)}</FieldRow>
      <FieldRow>{field('Bank_name', 'Bank name')}{field('Branch', 'Branch')}</FieldRow>
    </>
  );
}
BankFields.propTypes = { value: PropTypes.object.isRequired, onChange: PropTypes.func.isRequired };

/** Choose a ledger group; the list keeps its tree shape and finds a group by name or code. */
export function GroupPicker({ groups, value, onChange, label = 'Under Group', ...rest }) {
  return (
    <Autocomplete
      size="small" options={groups} value={groups.find((g) => g.id === value) || null} onChange={(_, g) => onChange(g?.id || '', g)}
      getOptionLabel={(g) => g.path} isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(options, { inputValue, getOptionLabel }) => {
        const text = inputValue.trim().toLowerCase();
        return text ? options.filter((g) => `${getOptionLabel(g)} ${g.group_code}`.toLowerCase().includes(text)) : options;
      }}
      renderOption={(props, g) => <li {...props} key={g.id}><span style={{ paddingLeft: g.depth * 16, fontWeight: g.depth ? 400 : 600 }}>{g.group_name}</span></li>}
      renderInput={(params) => <TextField {...params} required label={label} />} {...rest}
    />
  );
}
GroupPicker.propTypes = { groups: PropTypes.array.isRequired, value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired, label: PropTypes.string };
