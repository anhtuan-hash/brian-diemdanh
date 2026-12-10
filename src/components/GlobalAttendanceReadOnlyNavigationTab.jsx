import GlobalAttendanceNavigationTab from './GlobalAttendanceNavigationTab.jsx';
import { withAttendanceReadOnlyAccess } from '../utils/attendanceReadonlyAccess.js';

export default function GlobalAttendanceReadOnlyNavigationTab({ currentUser, ...props }) {
  const attendanceUser = withAttendanceReadOnlyAccess(currentUser);
  return <GlobalAttendanceNavigationTab {...props} currentUser={attendanceUser} />;
}
