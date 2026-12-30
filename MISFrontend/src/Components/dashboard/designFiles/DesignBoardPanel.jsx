import { Box, Stack, Typography } from '@mui/material';
import { DESIGN_BOARD_COLUMNS as BOARD_COLUMNS } from '../../../constants/orderStages';
import { STAGE_COLORS } from '../../../theme';
import { FileListRow } from './DesignFileItems';

// Design Board columns — folder stage number -> column, in the same order
// the (now-removed) Workflow Design parent column used. Stage 7 (Approval)
// and stages 1-4 are fully folder-auto-synced (see the backend's
// FOLDER_STAGE_TO_ORDER_STAGE); Final(5)/Printing(6) files are deliberately
// excluded here — those are handled by the explicit Confirm Final / Create
// Print Job actions in the other tabs, not by this board.
export const BOARD_STAGE_NUMBERS = new Set(BOARD_COLUMNS.map((c) => c.stageNumber));

export function DesignBoardPanel({ files, onRename, onAssign, onRelink, onDeliver, onConfirm, onCreatePrintJob, onEditPrintJob, onMoveToPrint }) {
  return (
    // Always one row of 5 columns: `auto-fit` used to strand the 5th column on
    // a row of its own. Below their minimum width the columns scroll sideways
    // instead of shrinking; on phones two and part of a third fit, which shows
    // there is more to the side.
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(5, minmax(132px, 1fr))', sm: 'repeat(5, minmax(100px, 1fr))', md: 'repeat(5, minmax(86px, 1fr))' },
        gap: 0.75,
        p: 0.75,
        overflowX: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {BOARD_COLUMNS.map((col) => {
        const colFiles = files.filter((f) => f.stageNumber === col.stageNumber);
        return (
          <Box
            key={col.key}
            sx={{
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              border: 'none',
              borderRadius: 2,
              bgcolor: 'grey.50',
              boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
              maxHeight: 420,
              overflow: 'hidden',
            }}
          >
            <Stack
              direction="row"
              alignItems="center"
              spacing={1}
              sx={{ px: 1, py: 0.4, minHeight: 40, bgcolor: STAGE_COLORS[col.key] || 'transparent', flexShrink: 0 }}
            >
              <Typography variant="caption" fontWeight={800} sx={{ flex: 1, whiteSpace: 'normal', lineHeight: 1.25 }}>{col.label}</Typography>
              <Typography
                variant="caption"
                fontWeight={800}
                color="text.primary"
                sx={{ minWidth: 18, textAlign: 'center' }}
              >
                {colFiles.length}
              </Typography>
            </Stack>
            <Stack spacing={0.4} sx={{ p: 0.75, overflowY: 'auto', flex: 1, minHeight: 0 }}>
              {colFiles.length === 0 ? (
                <Typography variant="caption" color="text.disabled" sx={{ textAlign: 'center', py: 2 }}>Nothing here.</Typography>
              ) : (
                colFiles.map((file) => (
                  <FileListRow
                    key={file.fileId}
                    file={file}
                    viewOnly={false}
                    hideStageChip
                    onRename={onRename}
                    onConfirm={file.stageNumber === 5 ? onConfirm : undefined}
                    onCreatePrintJob={file.stageNumber === 6 && file.printJobNumber == null ? onCreatePrintJob : undefined}
                    onEditPrintJob={file.stageNumber === 6 && file.printJobId ? onEditPrintJob : undefined}
                    onRelink={onRelink}
                    onAssign={onAssign}
                    onDeliver={onDeliver}
                    onMoveToPrint={onMoveToPrint}
                  />
                ))
              )}
            </Stack>
          </Box>
        );
      })}
    </Box>
  );
}
