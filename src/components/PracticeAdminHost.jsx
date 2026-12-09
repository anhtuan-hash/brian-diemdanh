import React, {useState} from 'react';
export function isPracticeAccount(user) {
  return Boolean(user?.provider === 'supabase' && user.approved === true &&
    user.role === 'teacher' && user.email === 'pek-demo-admin@accounts.brianenglish.studio' &&
    user.attendancePermissionsManaged === true && Array.isArray(user.permissions?.allowed) &&
    !user.permissions.allowed.some(id => id.startsWith('attendance:') || id === 'route:attendance'));
}
export default function PracticeAdminHost({onExit}) {
  const [revision,setRevision]=useState(0);
  return <div style={{height:'100dvh',display:'flex',flexDirection:'column',background:'#f7f4ed'}}>
    <header style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',padding:'10px 20px',borderBottom:'1px solid #ddd'}}>
      <strong>Mô phỏng Admin</strong><small>Dữ liệu thực hành hư cấu · Không kết nối dữ liệu chính thức</small>
      <button type="button" onClick={()=>setRevision(n=>n+1)}>Khôi phục</button>
      <button type="button" onClick={onExit}>Thoát mô phỏng</button>
    </header>
    <iframe key={revision} title="Không gian thực hành quản trị Điểm danh" src="/admin-demo/index.html" sandbox="allow-scripts" referrerPolicy="no-referrer" style={{width:'100%',flex:1,minHeight:0,border:0}} />
  </div>;
}
