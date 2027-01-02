import PropTypes from 'prop-types';
import { Typography } from '@mui/material';

/** Says which part of the page is which bank. */
export default function BankParts({ banks }) {
  const name = (no) => (banks?.[no]?.name ? `, ${banks[no].name}` : '');
  return (
    <Typography variant="body2" color="text.secondary">
      Top part: Cash. Middle part: Bank 1{name(1)}. Bottom part: Bank 2{name(2)}.
    </Typography>
  );
}

BankParts.propTypes = { banks: PropTypes.object };
