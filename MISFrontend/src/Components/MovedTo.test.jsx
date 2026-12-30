import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { expect, test } from 'vitest';
import KeepAliveOutlet from './KeepAliveOutlet';
import MovedTo from './MovedTo';

function Shell() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return <><button onClick={() => navigate('/old?q=5')}>old</button><button onClick={() => navigate('/other')}>other</button><output>{pathname + search}</output><KeepAliveOutlet /></>;
}

test('an old address leads to the new one on every visit, with its query', () => {
  render(<MemoryRouter initialEntries={['/other']}><Routes><Route element={<Shell />}>
    <Route path="/other" element={<p>other page</p>} />
    <Route path="/home" element={<p>home page</p>} />
    <Route path="/old" element={<MovedTo to="/home?tab=orders" />} />
  </Route></Routes></MemoryRouter>);
  for (let visit = 0; visit < 2; visit += 1) {
    fireEvent.click(screen.getByText('old'));
    expect(screen.getByText('/home?q=5&tab=orders')).toBeInTheDocument();
    fireEvent.click(screen.getByText('other'));
    expect(screen.getByText('/other')).toBeInTheDocument();
  }
});
