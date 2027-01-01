import { useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import WorkflowWidget from '../Components/dashboard/WorkflowWidget';
import PcWork from '../Components/dashboard/PcWork';
import { isOfficePc } from '../utils/authStorage';
import DashboardHome from './DashboardHome';
import { homeTabPath } from './homeTabPath';

/** The home screen: the numbered cards from enquiry to payment, then the board. */
export default function WorkflowHome({ active = true, showBoard = true, showTeam = true }) {
  const navigate = useNavigate();
  const { userName } = useAuth();
  const [toolbar, setToolbar] = useState(null);
  return (
    <Stack spacing={1.5}>
      {isOfficePc() && <PcWork />}
      <DashboardHome active={active} onHome actionsSlot={toolbar} onTeam={showTeam ? () => navigate(homeTabPath('teamFollowup')) : undefined} />
      {showBoard && userName && <WorkflowWidget actionsRef={setToolbar} />}
    </Stack>
  );
}
WorkflowHome.propTypes = { active: PropTypes.bool, showBoard: PropTypes.bool, showTeam: PropTypes.bool };
