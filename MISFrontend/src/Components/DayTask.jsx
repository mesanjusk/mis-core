import { useState } from 'react';
import PropTypes from 'prop-types';
import { Alert, Button, Dialog, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import DayBookPhoto from './DayBookPhoto';

/** One task of the day: complete, pending with a reason, or given to someone for today. Nothing is typed. */
export default function DayTask({ item, reasons, people, busy, error, code, onAnswer, onPhotoSaved, onBusy, onClose }) {
  const [step, setStep] = useState('');
  const big = { fullWidth: true, size: 'large', disabled: busy, sx: { py: 1.25 } };
  const finished = item.answer?.done && item.answer.givenTo;
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{item.title}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.25}>
          {item.optional && <Typography variant="body2" color="text.secondary">Nobody has this design yet. Mark it only if you worked on it.</Typography>}
          {item.detail && <Typography variant="body2" color="text.secondary">{item.detail}</Typography>}
          {error && <Alert severity="error">{error}</Alert>}
          {finished && <Alert severity="success">{item.answer.givenTo} has finished this.</Alert>}
          {!finished && !step && (
            <>
              {item.photo
                ? <DayBookPhoto code={code} id={item.id} again={Boolean(item.answer?.done)} onSaved={onPhotoSaved} onBusy={onBusy} />
                : <Button {...big} variant="contained" color="success" onClick={() => onAnswer({ done: true })}>Complete</Button>}
              <Button {...big} variant="outlined" color="warning" onClick={() => setStep('pending')}>Pending</Button>
              {!item.from && <Button {...big} variant="outlined" onClick={() => setStep('give')}>Give to someone for today</Button>}
            </>
          )}
          {step === 'pending' && (
            <>
              <Typography fontWeight={700}>Why is it pending?</Typography>
              {reasons.map((reason) => <Button key={reason} {...big} variant="outlined" color="warning" onClick={() => onAnswer({ done: false, reason })}>{reason}</Button>)}
            </>
          )}
          {step === 'give' && (
            <>
              <Typography fontWeight={700}>Who will do it today?</Typography>
              {!people.length && <Typography color="text.secondary">Nobody can take it now.</Typography>}
              {people.map((person) => (
                <Button key={person.uuid} {...big} variant="outlined" onClick={() => onAnswer({ to: person.uuid })}>
                  {person.name}{person.started ? '' : ' (not started yet)'}
                </Button>
              ))}
              <Typography variant="caption" color="text.secondary">If it is not finished today, it is back in your list tomorrow.</Typography>
            </>
          )}
          <Button disabled={busy} onClick={step ? () => setStep('') : onClose}>{step ? 'Back' : 'Close'}</Button>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

DayTask.propTypes = {
  item: PropTypes.object.isRequired, reasons: PropTypes.array.isRequired, people: PropTypes.array.isRequired,
  busy: PropTypes.bool, error: PropTypes.string, code: PropTypes.string, onPhotoSaved: PropTypes.func, onBusy: PropTypes.func, onAnswer: PropTypes.func.isRequired, onClose: PropTypes.func.isRequired,
};
