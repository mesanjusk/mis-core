import PropTypes from 'prop-types';
import { CssBaseline, ThemeProvider } from '@mui/material';
import theme from '../theme';

export function AppThemeProvider({ children }) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}

AppThemeProvider.propTypes = { children: PropTypes.node.isRequired };
