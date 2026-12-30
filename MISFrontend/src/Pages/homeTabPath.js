import { ROUTES } from '../constants/routes';

export const homeTabPath = (id) => `${ROUTES.HOME}?tab=${id}`;

/** The signed-in user's own tasks, inside Team Follow-up. */
export const MY_TASKS_PATH = `${homeTabPath('teamFollowup')}&followup=mine`;
