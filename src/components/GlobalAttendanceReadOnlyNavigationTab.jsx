import GlobalAttendanceNavigationTab from './GlobalAttendanceNavigationTab.jsx';
import AttendanceLiveViewer from './attendance/AttendanceLiveViewer.jsx';
import { withAttendanceReadOnlyAccess } from '../utils/attendanceReadonlyAccess.js';

export default function GlobalAttendanceReadOnlyNavigationTab({ currentUser, ...props }) {
  const attendanceUser = withAttendanceReadOnlyAccess(currentUser);
  if (props.standalone && attendanceUser?.attendanceDefaultReadOnly) {
    return <AttendanceLiveViewer key={attendanceUser.id} />;
  }
  return <GlobalAttendanceNavigationTab {...props} currentUser={attendanceUser} />;
}
