import { createContext, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { createAppTheme, THEME_PRESETS } from '../theme';

const DEFAULT_THEME = 'charcoal';
const ThemeConfigContext = createContext({
  themeKey: DEFAULT_THEME,
  setThemeKey: () => {},
  themeOptions: THEME_PRESETS,
});

export function AppThemeProvider({ children }) {
  const [themeKey, setThemeKeyState] = useState(DEFAULT_THEME);
  const theme = useMemo(() => createAppTheme(themeKey), [themeKey]);

  const setThemeKey = (next) => {
    setThemeKeyState(THEME_PRESETS[next] ? next : DEFAULT_THEME);
  };

  const value = useMemo(() => ({ themeKey, setThemeKey, themeOptions: THEME_PRESETS }), [themeKey]);

  return (
    <ThemeConfigContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ThemeConfigContext.Provider>
  );
}

AppThemeProvider.propTypes = { children: PropTypes.node.isRequired };

export const useThemeConfig = () => useContext(ThemeConfigContext);
