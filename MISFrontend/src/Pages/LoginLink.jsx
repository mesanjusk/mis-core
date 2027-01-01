import { useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';

import { ROUTES } from '../constants/routes';
import { useAuth } from '../context/AuthContext';
import { useIsAuthenticated } from '../hooks/useRouteAccess';
import { openLoginLink } from '../services/userService';
import { isAttendanceOnly, setStoredToken } from '../utils/authStorage';

/**
 * A one-time login link, opened on the person's own phone, or on an office PC
 * (`pc`). It signs in on the button, not on opening, so a chat app's link preview
 * cannot use it up. The token is after the # and so is never sent as part of the
 * address. The server decides what the login opens: attendance, or the MIS.
 */
export default function LoginLink({ pc = false }) {
  const [token] = useState(() => window.location.hash.slice(1));
  const { userName, setAuthData } = useAuth();
  const signedIn = useIsAuthenticated();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const signIn = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await openLoginLink(token);
      setStoredToken(data.token);
      setAuthData({
        userName: data.userName, userGroup: data.userGroup,
        mobileNumber: data.userMobile || '', permissions: data.permissions || {},
      });
      window.history.replaceState(window.history.state, '', pc ? ROUTES.PC_LINK : ROUTES.LOGIN_LINK);
      setDone(true);
    } catch (err) {
      setError(err?.response?.data?.message || 'No connection to the MIS. Please check your internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Paper variant="outlined" sx={{ width: '100%', maxWidth: 420, p: 3, borderRadius: 3 }}>
        <Stack spacing={2} textAlign="center">
          <Typography variant="h5" fontWeight={800}>{done ? `Welcome, ${userName}` : 'SK Digital MIS'}</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {done || (signedIn && (error || !token)) ? (
            <>
              <Alert severity="success">
                You are signed in as {userName}. {isAttendanceOnly() ? 'From now on, just scan the QR in the office.' : 'This browser will remember it.'}
              </Alert>
              {!isAttendanceOnly() && <Button variant="contained" component={Link} to={ROUTES.HOME}>Open MIS</Button>}
            </>
          ) : (
            <>
              <Typography color="text.secondary">
                {pc
                  ? 'Do this once, on the office PC. The MIS will then open in this browser without a password.'
                  : 'Do this once, on your own phone. This browser will then remember you for attendance.'}
              </Typography>
              {!pc && token && signedIn && !isAttendanceOnly() && (
                <Alert severity="warning">
                  This browser is signed in to the MIS as {userName}. This link will change it to attendance only.
                </Alert>
              )}
              {token && !error.startsWith('This link') && (
                <Button variant="contained" size="large" disabled={busy} onClick={signIn} sx={{ py: 1.75, fontWeight: 700 }}>
                  {pc ? 'Sign in on this PC' : 'Sign in on this phone'}
                </Button>
              )}
              {!token && <Alert severity="info">This link is not complete. Please ask the admin for a new one.</Alert>}
            </>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}

LoginLink.propTypes = { pc: PropTypes.bool };
