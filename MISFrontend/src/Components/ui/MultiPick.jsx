import PropTypes from 'prop-types';
import { Autocomplete, Checkbox, TextField } from '@mui/material';

/** Choose several from a list with tick boxes; the choices show as chips. */
export default function MultiPick({ label, options, value, onChange, labels = {}, helperText }) {
  // A saved choice that is no longer in the list stays visible and is not lost on save.
  const all = [...new Set([...options, ...value])];
  return (
    <Autocomplete
      multiple
      disableCloseOnSelect
      size="small"
      options={all}
      value={value}
      onChange={(_event, next) => onChange(next)}
      getOptionLabel={(option) => labels[option] || option}
      renderOption={(props, option, { selected }) => (
        <li {...props} key={option}><Checkbox size="small" checked={selected} sx={{ p: 0.5, mr: 0.5 }} />{labels[option] || option}</li>
      )}
      ChipProps={{ size: 'small' }}
      renderInput={(params) => <TextField {...params} label={label} helperText={helperText} />}
    />
  );
}
MultiPick.propTypes = {
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.string).isRequired,
  value: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
  labels: PropTypes.object,
  helperText: PropTypes.string,
};
