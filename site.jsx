import React, { useEffect, useRef, useState } from 'react';
import AdminMfaSecurity from './src/components/AdminMfaSecurity.jsx';
import PracticeAdminHost, {isPracticeAccount} from './src/components/PracticeAdminHost.jsx';
import AttendanceDisplaySettings, { useAttendanceDisplay } from './src/components/AttendanceDisplaySettings.jsx';
import AttendanceWorkspace from './src/pages/AttendanceWorkspace.jsx';
import AttendancePermissions from './src/pages/AttendancePermissions.jsx';
import AttendanceAdminSecurity from './src/pages/AttendanceAdminSecurity.jsx';
import AttendanceTeacherSettings from './src/pages/AttendanceTeacherSettings.jsx';
import AuthPage from './src/pages/AuthPage.jsx';
import { bootRuntimeCore, getRuntimeClient } from './src/services/runtime/core.js';
import { useRuntimeCore } from './src/services/runtime/useRuntimeCore.js';
import { withAttendanceReadOnlyAccess } from './src/utils/attendanceReadonlyAccess.js';
import { initializeAuthSession, logoutUser } from './src/utils/auth.js';
import { hasRouteAccess } from './src/utils/permissions.js';
import { installUsernameAuthBridge } from './src/utils/usernameAccounts.js';
import './src/supplementalLearningRouteBootstrap.js';
import { IS_SANDBOX, SANDBOX_ACCOUNT_ID, enterSandbox, exitSandbox, resetSandbox, sandboxExpiry } from './src/utils/attendanceSandbox.js';

installUsernameAuthBridge();

function readRoute() {
  const { hash, href } = window.location;
  if (href.includes('type=recovery') || href.includes('recovery=1')) return 'login';
  if (/^#\/register(?:$|\?)/.test(hash)) return 'register';
  if (hash === '#/demo-admin') return 'demo-admin';
  if (hash === '#/phan-quyen') return 'permissions';
  if (hash === '#/bao-mat') return 'security';
  if (hash === '#/cai-dat') return 'settings';
  return 'attendance';
}

function SandboxEntry({ user }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const started = useRef(false);
  async function start() {
    if(started.current) return;
    started.current=true; setBusy(true); setError('');
    try { await enterSandbox(getRuntimeClient()); }
    catch(e) { started.current=false; setError(e?.message || 'Không thể mở Sandbox.'); setBusy(false); }
  }
  useEffect(()=>{ void start(); },[]);
  return <main className="attendance-site-status">
    <h1>Chế độ trải nghiệm quản trị</h1>
    <p>{busy ? 'Đang tạo bản sao dữ liệu riêng cho phiên trải nghiệm…' : 'Mọi thao tác chỉ tác động lên bản sao.'}</p>
    {error && <p role="alert">{error}</p>}
    {!busy && <button type="button" onClick={start}>Thử lại</button>}
    <button type="button" disabled={busy} onClick={()=>logoutUser()}>Đăng xuất</button>
  </main>;
}

export default function AttendanceSite() {
  const runtime = useRuntimeCore();
  const [route, setRoute] = useState(readRoute);
  const [signOutError, setSignOutError] = useState(false);
  const [sandboxBusy,setSandboxBusy] = useState(false);
  const [sandboxError,setSandboxError] = useState('');
  const attendanceHash = useRef(
    /^#\/(?:attendance|phan-quyen|bao-mat|cai-dat)(?:$|\?)/.test(window.location.hash) ? window.location.hash : '#/attendance',
  );
  const user = runtime.profile;
  const admin = user?.role === 'admin';
  const sandboxEntry = !IS_SANDBOX && user?.id === SANDBOX_ACCOUNT_ID && user.approved === true;
  const sandboxInvalid = IS_SANDBOX && (!user || user.id !== SANDBOX_ACCOUNT_ID || user.approved !== true || sandboxExpiry() <= Date.now());
  const teacher = user?.role === 'teacher' || user?.role === 'department_head';
  const accountNames = String(user?.name || '').trim().split(/\s+/).filter(Boolean);
  const accountInitials = (accountNames[0]?.[0] || '') + (accountNames.length > 1 ? accountNames.at(-1)[0] : '');
  const isSignedIn = user?.provider === 'supabase' && user.approved === true;
  const showLogin = !isSignedIn || route === 'login';
  const canAccess = isSignedIn && hasRouteAccess(withAttendanceReadOnlyAccess(user), 'attendance');
  const adminPage = route === 'permissions' || route === 'security';
  const canOpenPage = route === 'settings' ? teacher : canAccess && (!adminPage || admin);
  const accountPage = adminPage || route === 'settings';
  const canSetDisplay = !showLogin && canAccess && admin;
  const displaySettings = useAttendanceDisplay(getRuntimeClient(), !showLogin && canAccess ? user.id : null);
  const [displayPreview, setDisplayPreview] = useState(null);
  const draftDisplay = canSetDisplay && displayPreview?.accountId === user.id ? displayPreview.value : null;
  const display = draftDisplay ?? displaySettings.display;

  useEffect(() => {
    const syncRoute = () => setRoute(readRoute());
    window.addEventListener('hashchange', syncRoute);
    return () => window.removeEventListener('hashchange', syncRoute);
  }, []);

  useEffect(() => {
    if (!isSignedIn) return undefined;
    const refresh = () => { void initializeAuthSession({ force: true }).catch(() => {}); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [isSignedIn, user?.id]);

  useEffect(() => {
    if (!IS_SANDBOX || !runtime.ready) return;
    if (sandboxInvalid) { void exitSandbox(getRuntimeClient(),{expired:true}); return; }
    const timer=window.setTimeout(()=>{void exitSandbox(getRuntimeClient(),{expired:true});},Math.max(0,sandboxExpiry()-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[runtime.ready,sandboxInvalid,user?.id]);

  async function handleResetSandbox() {
    if(sandboxBusy || !window.confirm('Khôi phục bản sao và hủy toàn bộ thay đổi của phiên này?')) return;
    setSandboxBusy(true);setSandboxError('');
    try { await resetSandbox(getRuntimeClient()); }
    catch(e) { setSandboxError(e?.message || 'Không khôi phục được.');setSandboxBusy(false); }
  }

  async function handleLogout() {
    setSignOutError(false);
    try {
      if(IS_SANDBOX) { await exitSandbox(getRuntimeClient()); return; }
      await logoutUser();
      attendanceHash.current = '#/attendance';
      window.location.hash = '#/login';
    } catch {
      setSignOutError(true);
    }
  }

  if (!runtime.ready) {
    return runtime.phase === 'error' ? (
      <main className="attendance-site-status">
        <h1>Điểm danh</h1>
        <p role="alert">Chưa thể kết nối để kiểm tra phiên đăng nhập.</p>
        <button type="button" onClick={() => bootRuntimeCore({ force: true }).catch(() => {})}>Thử lại</button>
      </main>
    ) : <p className="attendance-site-status" role="status">Đang kiểm tra phiên đăng nhập…</p>;
  }

  if (!IS_SANDBOX && isPracticeAccount(user)) return <PracticeAdminHost onExit={handleLogout}/>;
  if (IS_SANDBOX && sandboxInvalid) return <main className="attendance-site-status"><p>Phiên trải nghiệm đã kết thúc.</p><button type="button" onClick={()=>exitSandbox(getRuntimeClient(),{expired:true})}>Về đăng nhập</button></main>;
  if (sandboxEntry) return <AdminMfaSecurity user={{...user,role:'admin',attendanceMfaRequired:true}} route="attendance" language="vi" requireForAttendance><SandboxEntry user={user}/></AdminMfaSecurity>;

  return (
    <div className="app-shell attendance-site" data-route={showLogin ? 'login' : 'attendance'}
      style={{ '--attendance-wallpaper-opacity': display.opacity / 100 }}
      data-attendance-wallpaper-off={display.opacity === 0 || undefined}
      data-attendance-clear-surfaces={display.clearSurfaces || undefined}
      data-attendance-editorial-account={!showLogin && canOpenPage && accountPage ? route : undefined}>
      {showLogin ? (
        <AuthPage language="vi" mode={route === 'register' ? 'register' : 'login'}
          onLogin={() => { window.location.hash = attendanceHash.current; }} />
      ) : (
        <>
          <div className="attendance-wallpaper" aria-hidden="true" />
          <header className="attendance-site-header">
            <a href="#/attendance" aria-label="@brianverse · Trang chính Điểm danh">
              <span className="attendance-brand-mark" aria-hidden="true">
                <img src="/brian-english-brand-logo.png" alt="" width="940" height="760" />
              </span>
              <strong className="attendance-site-title">Điểm danh</strong>
              <strong className="attendance-editorial-wordmark">@brianverse</strong>
              <span className="attendance-editorial-site-caption">Điểm danh lớp phụ đạo &amp; bồi dưỡng</span>
            </a>
            <div>
              <span className="attendance-site-account" title={user.name}>
                <span className="attendance-editorial-avatar" aria-hidden="true">{accountInitials.toLocaleUpperCase('vi-VN')}</span>
                <span className="attendance-site-account-name">{user.name}</span>
              </span>
              {canSetDisplay && (
                <AttendanceDisplaySettings key={user.id} settings={displaySettings} draft={draftDisplay}
                  onPreview={(value) => setDisplayPreview(value ? { accountId: user.id, value } : null)} />
              )}
              {admin && <a href="#/phan-quyen" aria-current={route === 'permissions' ? 'page' : undefined}>Phân quyền</a>}
              {admin && <a href="#/demo-admin" aria-current={route === 'demo-admin' ? 'page' : undefined}>Mô phỏng</a>}
              {admin && <a href="#/bao-mat" aria-current={route === 'security' ? 'page' : undefined}>Bảo mật</a>}
              {teacher && <a href="#/cai-dat" aria-current={route === 'settings' ? 'page' : undefined}>Cài đặt</a>}
              <button type="button" onClick={handleLogout}>Đăng xuất</button>
            </div>
          </header>
          {IS_SANDBOX && <div role="status" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,padding:'8px 16px',background:'#f5e6c7',color:'#362713',flexWrap:'wrap'}}><strong>SANDBOX ADMIN · CHẾ ĐỘ TRẢI NGHIỆM</strong><span>Thao tác mô phỏng · không ghi vào dữ liệu chính thức</span><button type="button" disabled={sandboxBusy} onClick={handleResetSandbox}>Khôi phục dữ liệu</button></div>}
          {sandboxError && <p role="alert">{sandboxError}</p>}
          {signOutError && <p className="attendance-site-status" role="alert">Chưa đăng xuất được. Vui lòng thử lại.</p>}
          {canOpenPage ? (
            <AdminMfaSecurity key={user.id} user={user} route="attendance" language="vi" requireForAttendance>
              <main className="attendance-site-content">
                {route === 'demo-admin' && admin && <PracticeAdminHost onExit={()=>{window.location.hash='#/attendance';}}/>}
                {route === 'permissions' && <AttendancePermissions />}
                {route === 'security' && <AttendanceAdminSecurity required={user.attendanceMfaRequired} />}
                {route === 'settings' && <AttendanceTeacherSettings />}
                {route === 'attendance' && <AttendanceWorkspace key={JSON.stringify(user.permissions.allowed)} currentUser={user} language="vi" />}
              </main>
            </AdminMfaSecurity>
          ) : (
            <main className="attendance-site-status">
              <h1>Điểm danh</h1>
              <p role="alert">Tài khoản này chưa có quyền truy cập Điểm danh.</p>
            </main>
          )}
        </>
      )}
    </div>
  );
}
