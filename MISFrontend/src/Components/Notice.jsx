import PropTypes from 'prop-types';
import { Alert, Box, Paper, Stack, Typography } from '@mui/material';

/** A page of its own with one message. */
export default function Notice({ title, children }) {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ width: '100%', maxWidth: 420, p: 3, borderRadius: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h5" fontWeight={800} textAlign="center">{title}</Typography>
          <Alert severity="info">{children}</Alert>
        </Stack>
      </Paper>
    </Box>
  );
}

Notice.propTypes = { title: PropTypes.string.isRequired, children: PropTypes.node.isRequired };
