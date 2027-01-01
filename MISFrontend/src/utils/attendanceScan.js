import { ROUTES } from '../constants/routes';

export const scanPathFor = (code) => `${ROUTES.ATTENDANCE_SCAN}?code=${encodeURIComponent(code)}`;
