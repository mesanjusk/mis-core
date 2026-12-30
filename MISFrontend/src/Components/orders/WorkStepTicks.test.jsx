import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WorkStepTicks from './WorkStepTicks';

const steps = ['Design', 'Printing', 'Frame', 'Fitting'].map((name) => ({ name, usual: true }));

describe('work ticks on an order line', () => {
  it('starts with the usual work and keeps the order of the list', () => {
    const onChange = vi.fn();
    const { rerender } = render(<WorkStepTicks steps={steps} onChange={onChange} />);
    expect(screen.getAllByRole('checkbox').every((c) => c.checked)).toBe(true);
    fireEvent.click(screen.getByLabelText('Design'));
    expect(onChange).toHaveBeenLastCalledWith(['Printing', 'Frame', 'Fitting']);
    rerender(<WorkStepTicks steps={steps} value={['Fitting']} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Frame'));
    expect(onChange).toHaveBeenLastCalledWith(['Frame', 'Fitting']);
  });
  it('keeps at least one ticked', () => {
    const onChange = vi.fn();
    render(<WorkStepTicks steps={steps} value={['Fitting']} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Fitting'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
