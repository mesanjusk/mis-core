import { alpha, createTheme } from '@mui/material/styles';

/** Header colour of each workflow stage, the same everywhere: deeper blue as the work moves on, grey on hold. */
export const STAGE_COLORS = {
  todaysNew: '#f0f7fd',
  oldPending: '#e3f0fa',
  designApproval: '#d5e8f7',
  hold: '#e3e8ed',
  readyToPrint: '#c7e0f4',
  print: '#b9d8f1',
  fitting: '#abd0ee',
  bindPack: '#9dc8eb',
  ready: '#8cc0e8',
};

/** The one palette: light blue for actions, white surfaces, grey for the rest. */
export const COLORS = {
  primary: '#2b78b8',
  primaryDark: '#1f5f96',
  primaryLight: '#8cc0e8',
  secondary: '#5b6b7b',
  background: '#f5f7fa',
  paper: '#ffffff',
  surface: '#eaf4fc',
  border: '#e1e7ee',
};

export function createAppTheme() {
  const preset = COLORS;
  const TEXT = '#1a2332';
  const TEXT_SECONDARY = '#52687a';

  return createTheme({
    palette: {
      mode: 'light',
      primary: {
        main: preset.primary,
        dark: preset.primaryDark,
        light: preset.primaryLight,
        contrastText: '#ffffff',
      },
      secondary: {
        main: preset.secondary,
        dark: '#43505d',
        light: '#a9b5c1',
        contrastText: '#ffffff',
      },
      success: { main: '#1E9E5A', light: '#D1FAE5', dark: '#14734A' },
      warning: { main: '#D97706', light: '#FEF3C7', dark: '#B45309' },
      error:   { main: '#DC2626', light: '#FEE2E2', dark: '#B91C1C' },
      info:    { main: '#3b8fd0', light: '#EAF4FC', dark: '#1f5f96' },
      background: {
        default: preset.background,
        paper: preset.paper,
      },
      text: {
        primary: TEXT,
        secondary: TEXT_SECONDARY,
      },
      divider: preset.border,
    },
    shape: { borderRadius: 4 },
    typography: {
      fontFamily: "Inter, Roboto, 'Segoe UI', Arial, sans-serif",
      fontSize: 13,
      h4: { fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.01em' },
      h5: { fontSize: '1.1rem',  fontWeight: 800 },
      h6: { fontSize: '1rem',    fontWeight: 700 },
      subtitle1: { fontSize: '0.95rem', fontWeight: 700 },
      subtitle2: { fontSize: '0.88rem', fontWeight: 700 },
      body2: { fontSize: '0.83rem' },
      caption: { fontSize: '0.74rem' },
      button: { fontWeight: 700, letterSpacing: '0.01em' },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          // index.css carries fallback values; these follow this palette.
          'html:root': {
            '--crm-primary': preset.primary,
            '--crm-primary-dark': preset.primaryDark,
            '--crm-secondary': preset.secondary,
            '--crm-accent': preset.primaryLight,
            '--crm-bg': preset.background,
            '--crm-bg-soft': preset.surface,
            '--crm-surface-soft': preset.background,
            '--crm-border': preset.border,
            '--crm-sidebar-2': preset.surface,
          },
          html: { height: '100%' },
          body: { height: '100%', backgroundColor: preset.background },
          '#root': { height: '100%' },
          '*::-webkit-scrollbar': { width: 5, height: 5 },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: alpha(preset.primary, 0.25),
            borderRadius: 999,
          },
          '*::-webkit-scrollbar-track': { background: 'transparent' },
        },
      },
      MuiAppBar: {
        styleOverrides: {
          root: {
            backgroundColor: preset.paper,
            borderBottom: `1px solid ${preset.border}`,
            boxShadow: 'none',
            color: TEXT,
          },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paper: { backgroundColor: preset.paper },
          paperAnchorLeft: { borderRight: `1px solid ${preset.border}` },
        },
      },
      // Every popup: white, softly rounded, a plain title over a hairline.
      MuiBackdrop: {
        styleOverrides: {
          root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: 'rgba(43,62,82,0.32)' } },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 16,
            border: `1px solid ${preset.border}`,
            boxShadow: '0 20px 48px rgba(31,62,96,0.16)',
            '@media (max-width:600px)': {
              margin: 12,
              '&.MuiDialog-paperFullWidth': { width: 'calc(100% - 24px)', maxWidth: 'calc(100% - 24px)' },
            },
          },
          paperFullScreen: {
            borderRadius: 0,
            border: 0,
            '@media (max-width:600px)': {
              margin: 0,
              '&.MuiDialog-paperFullWidth': { width: '100%', maxWidth: '100%' },
            },
          },
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: {
            padding: '14px 20px',
            fontSize: '1rem',
            fontWeight: 700,
            '& + .MuiDialogContent-root:not(.MuiDialogContent-dividers)': { paddingTop: 8 },
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: { root: { padding: '16px 20px' }, dividers: { borderColor: preset.border } },
      },
      MuiDialogActions: {
        styleOverrides: { root: { padding: '12px 20px', gap: 4, borderTop: `1px solid ${preset.border}` } },
      },
      MuiPopover: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            border: `1px solid ${preset.border}`,
            boxShadow: '0 10px 28px rgba(31,62,96,0.12)',
          },
        },
      },
      MuiAutocomplete: {
        styleOverrides: {
          paper: {
            borderRadius: 12,
            border: `1px solid ${preset.border}`,
            boxShadow: '0 10px 28px rgba(31,62,96,0.12)',
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: { backgroundColor: '#43505d', fontSize: '0.72rem', borderRadius: 6 },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 10 },
          standardInfo: { backgroundColor: preset.surface, color: preset.primaryDark },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            '&:hover': { backgroundColor: preset.background },
            '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: preset.surface, color: preset.primaryDark },
          },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            '&:hover': { backgroundColor: preset.background },
            '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: preset.surface },
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            borderColor: preset.border,
            '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: preset.surface, color: preset.primaryDark },
          },
        },
      },
      MuiTableCell: {
        styleOverrides: { root: { borderColor: preset.border }, stickyHeader: { backgroundColor: preset.background } },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            border: `1px solid ${preset.border}`,
            boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
            backgroundImage: 'none',
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          rounded: { borderRadius: 12 },
          outlined: { borderColor: preset.border },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 9,
            textTransform: 'none',
            fontWeight: 700,
            minHeight: 36,
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 7, fontWeight: 600 },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 9,
            backgroundColor: '#FFFFFF',
            '& fieldset': { borderColor: preset.border },
            '&:hover fieldset': { borderColor: preset.primary },
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 700,
            minHeight: 44,
          },
        },
      },
      MuiTableHead: {
        styleOverrides: {
          root: {
            '& .MuiTableCell-root': {
              backgroundColor: preset.background,
              fontWeight: 700,
              color: TEXT_SECONDARY,
              borderBottom: `1px solid ${preset.border}`,
            },
          },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            '&:hover': { backgroundColor: alpha(preset.primary, 0.03) },
          },
        },
      },
      MuiBottomNavigation: {
        styleOverrides: {
          root: {
            borderTop: `1px solid ${preset.border}`,
            backgroundColor: 'transparent',
            height: 64,
          },
        },
      },
      MuiBottomNavigationAction: {
        styleOverrides: {
          root: {
            minWidth: 48,
            '&.Mui-selected': { color: preset.primary },
            '& .MuiBottomNavigationAction-label': {
              fontSize: '0.65rem',
              fontWeight: 600,
            },
          },
        },
      },
      MuiFab: {
        styleOverrides: {
          root: {
            boxShadow: `0 4px 12px ${alpha(preset.primary, 0.25)}`,
          },
        },
      },
      MuiSpeedDialAction: {
        styleOverrides: { staticTooltipLabel: { whiteSpace: 'nowrap', fontSize: '0.8rem', borderRadius: 8 } },
      },
      MuiSwitch: {
        styleOverrides: {
          switchBase: {
            '&.Mui-checked': { color: preset.primary },
            '&.Mui-checked + .MuiSwitch-track': { backgroundColor: preset.primary },
          },
        },
      },
    },
  });
}

export const lightTheme = createAppTheme();
export default lightTheme;
