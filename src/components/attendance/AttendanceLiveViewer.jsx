import React, {useEffect,useMemo,useState} from 'react';
import {getRuntimeClient} from '../../services/runtime/core.js';
import AttendanceDailySchedule from './AttendanceDailySchedule.jsx';
import AttendanceEditorialHeading from './AttendanceEditorialHeading.jsx';
import {AttendanceViewerSummary} from '../GlobalAttendanceNavigationTab.jsx';
import {AttendanceUiIcon} from './AttendanceWorkspaceUI.jsx';
import {isExtraClassScheduledOnDate} from '../../utils/extraClassSchedule2026.js';

const TABS=[['quick','Điểm danh nhanh'],['calendar','Lịch điểm danh'],['manage','Quản lý lớp'],['history','Lịch sử'],['report','Báo cáo'],['supplemental','Học bổ sung'],['archive','Kho lưu trữ']];
const getTab=()=>{const t=new URLSearchParams(window.location.hash.split('?')[1]||'').get('tab');return TABS.some(([id])=>id===t)?t:t==='calendar-class'?'quick':'calendar';};
const todayVN=()=>new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const lastDay=month=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
const status=s=>({completed:'Đã điểm danh',cancelled:'Đã hủy',present:'Có mặt',late:'Đi trễ',tardy:'Đi trễ',absent:'Vắng'})[s]||s||'Chưa điểm danh';
const type=t=>t==='gifted'?'Bồi dưỡng HSG':t==='remedial'?'Phụ đạo':t||'—';
const num=v=>Number(v||0);
const panel={padding:20,border:'1px solid #dedbd3',background:'#fff',borderRadius:12,minWidth:0};
const flex={display:'flex',gap:16,flexWrap:'wrap',alignItems:'end',margin:'16px 0'};
const field={display:'grid',gap:5,minWidth:180};
const titles={quick:'Phiếu điểm danh',manage:'Quản lý lớp',history:'Lịch sử điểm danh',report:'Báo cáo chuyên cần'};
function Table({columns,rows,empty='Không có dữ liệu trong phạm vi này.'}){
  return rows.length?<div style={{overflow:'auto',maxHeight:'60vh'}}><table style={{width:'100%',borderCollapse:'collapse',textAlign:'left'}}><thead style={{position:'sticky',top:0,background:'#f4f2ec',zIndex:1}}><tr>{columns.map(c=><th key={c} style={{padding:10,borderBottom:'1px solid #ccc',whiteSpace:'nowrap'}}>{c}</th>)}</tr></thead><tbody>{rows.map(({key,cells})=><tr key={key}>{cells.map((value,i)=><td key={i} style={{padding:10,borderBottom:'1px solid #eee'}}>{value??'—'}</td>)}</tr>)}</tbody></table></div>:<p>{empty}</p>;
}
export default function AttendanceLiveViewer(){
  const client=getRuntimeClient();
  const today=todayVN();
  const [tab,setTab]=useState(getTab);
  const [date,setDate]=useState(today);
  const [month,setMonth]=useState(today.slice(0,7));
  const [classId,setClassId]=useState('');
  const [query,setQuery]=useState('');
  const [room,setRoom]=useState('all');
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState({classes:[],sessions:[]});
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [detail,setDetail]=useState([]);
  const [detailError,setDetailError]=useState('');
  const [detailBusy,setDetailBusy]=useState(false);
  const [dimension,setDimension]=useState('teacher');
  const rangeMonth=tab==='history'||tab==='report';
  const from=rangeMonth?month+'-01':date;
  const to=rangeMonth?lastDay(month):date;
  const special=tab==='archive'||tab==='supplemental';
  useEffect(()=>{const update=()=>{setTab(getTab());setQuery('');};window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);
  const navigate=next=>{setTab(next);setQuery('');window.history.replaceState(null,'','#/attendance?tab='+next);};
  useEffect(()=>{
    if(special)return;
    let active=true;setBusy(true);setError('');setData({classes:[],sessions:[]});
    (async()=>{try{
      if(!client)throw Error('Chưa kết nối cơ sở dữ liệu.');
      const {data:payload,error:e}=await client.rpc('bes_attendance_viewer_live_data',{p_from:from,p_to:to});
      if(e)throw e;
      if(active){const classes=payload?.classes||[];setData({classes,sessions:payload?.sessions||[]});setClassId(id=>classes.some(c=>c.id===id)?id:(classes.find(c=>c.active)?.id||classes[0]?.id||''));}
    }catch(e){if(active)setError(e.message||'Không thể tải dữ liệu thật.');}finally{if(active)setBusy(false);}})();
    return()=>{active=false;};
  },[client,from,to,revision,special]);
  const classes=data.classes;
  const activeClasses=classes.filter(c=>c.active);
  const selected=classes.find(c=>c.id===classId);
  const session=data.sessions.find(s=>s.class_id===classId&&s.attendance_date===date);
  useEffect(()=>{
    let active=true;setDetail([]);setDetailError('');setDetailBusy(false);
    if(tab!=='quick'||busy||!selected?.can_view_details||!client)return;
    setDetailBusy(true);
    (async()=>{try{
      let result;
      if(session?.session_status==='completed')result=await client.from('bes_extra_attendance_records').select('student_full_name,school_class_name,status').eq('session_id',session.id).order('student_full_name');
      else if(!session)result=await client.from('bes_extra_class_members').select('student_full_name,school_class_name').eq('class_id',selected.id).eq('active',true).order('student_full_name');
      else result={data:[]};
      if(result.error)throw result.error;
      if(active)setDetail(result.data||[]);
    }catch(e){if(active)setDetailError(e.message||'Chưa tải được chi tiết.');}finally{if(active)setDetailBusy(false);}})();
    return()=>{active=false;};
  },[client,tab,busy,selected?.id,selected?.can_view_details,session?.id,session?.session_status,revision]);
  const matches=(...values)=>values.join(' ').toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi').trim());
  const filteredClasses=classes.filter(c=>matches(c.class_name,c.subject,c.teacher_name,c.room));
  const filteredSessions=data.sessions.filter(s=>matches(s.class_name,s.subject,s.teacher_name,s.teaching_room));
  const completed=data.sessions.filter(s=>s.session_status==='completed');
  const report=useMemo(()=>{
    const map=new Map();
    data.sessions.filter(s=>s.session_status==='completed').forEach(s=>{
      const key=dimension==='teacher'?(s.teacher_name||'Chưa ghi giáo viên'):(s.class_name||'Chưa ghi lớp');
      const row=map.get(key)||{key,sessions:0,periods:0,total:0,present:0,absent:0};
      row.sessions++;row.periods+=num(s.lesson_periods);row.total+=num(s.total_students);row.present+=num(s.present_count);row.absent+=num(s.absent_count);map.set(key,row);
    });
    return [...map.values()].sort((a,b)=>b.periods-a.periods||a.key.localeCompare(b.key,'vi'));
  },[data.sessions,dimension]);
  const openClass=(c,s)=>{setClassId(c?.id||s?.class_id||'');if(s?.attendance_date)setDate(s.attendance_date);navigate('quick');};
  const search=<label style={field}>Tìm kiếm<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Lớp, môn, giáo viên…"/></label>;
  const monthInput=<label style={field}>Tháng<input type="month" value={month} max={today.slice(0,7)} onChange={e=>{if(e.target.value)setMonth(e.target.value);}}/></label>;
  return <div className="attendance-standalone-root" data-attendance-workspace="standalone"><section className="attendance-shell is-standalone" data-attendance-editorial-view={tab==='manage'||tab==='report'||tab==='archive'?tab:undefined} data-editorial-page={tab==='calendar'||tab==='history'?tab:undefined} aria-label="Điểm danh chỉ xem">
    <nav className="attendance-tabs" aria-label="Phân hệ điểm danh">{TABS.map(([id,label])=><button key={id} type="button" className={id===tab?'is-active':''} aria-current={id===tab?'page':undefined} onClick={()=>navigate(id)}><AttendanceUiIcon name={id} size={18}/>{label}</button>)}<button type="button" className="ae-nav-refresh" aria-label="Làm mới dữ liệu" onClick={()=>setRevision(v=>v+1)}><AttendanceUiIcon name="refresh"/></button></nav>
    <main className="attendance-content">
      {special?<AttendanceViewerSummary key={tab+':'+revision} client={client} kind={tab}/>:<>
      {error?<div className="attendance-banner is-error" role="alert">{error} <button type="button" onClick={()=>setRevision(v=>v+1)}>Thử lại</button></div>:null}
      {tab==='calendar'?<AttendanceDailySchedule editorial classes={activeClasses} sessions={data.sessions} date={date} maxDate={today} loading={busy} roomFilter={room} onDateChange={v=>{if(v)setDate(v);}} onRoomFilterChange={setRoom} teacherLabelForClass={c=>c.teacher_name||'—'} onOpenClass={openClass}/>:<section style={panel}>
      <AttendanceEditorialHeading title={titles[tab]||'Điểm danh'} loading={busy} metrics={tab==='report'?[{label:'Buổi đã chốt',value:completed.length},{label:'Tiết dạy',value:completed.reduce((a,s)=>a+num(s.lesson_periods),0).toLocaleString('vi-VN')},{label:'Lượt có mặt',value:completed.reduce((a,s)=>a+num(s.present_count),0)}]:tab==='history'?[{label:'Buổi học',value:data.sessions.length},{label:'Đã điểm danh',value:completed.length}]:[{label:'Lớp đang hoạt động',value:activeClasses.length}]}/>
      {tab==='quick'?<>
        <div style={flex}><label style={field}>Lớp<select value={classId} onChange={e=>setClassId(e.target.value)}><option value="">Chọn lớp</option>{classes.map(c=><option key={c.id} value={c.id}>{c.class_name} · {c.subject}</option>)}</select></label><label style={field}>Ngày<input type="date" value={date} max={today} onChange={e=>{if(e.target.value)setDate(e.target.value);}}/></label></div>
        {busy?<p role="status">Đang tải dữ liệu…</p>:selected?<><h2>{selected.class_name}</h2><p>{type(selected.class_type)} · {selected.subject||'—'} · {session?.teacher_name||selected.teacher_name||'—'} · Phòng {session?.teaching_room||selected.room||'—'}</p>
        <Table columns={['Trạng thái','Sĩ số','Có mặt','Vắng','Số tiết']} rows={[{key:selected.id,cells:[session?status(session.session_status):isExtraClassScheduledOnDate(selected,date)?'Chưa điểm danh':'Không có lịch / dữ liệu ngày này',session?.total_students??selected.member_count,session?.session_status==='completed'?session.present_count:null,session?.session_status==='completed'?session.absent_count:null,session?.lesson_periods]}]}/>
        {selected.can_view_details?<><h3>Danh sách học sinh</h3>{detailError?<p role="alert">{detailError}</p>:detailBusy?<p>Đang tải chi tiết…</p>:<Table columns={['Học sinh','Lớp chính khóa','Trạng thái']} rows={detail.map((r,i)=>({key:i,cells:[r.student_full_name,r.school_class_name,r.status?status(r.status):'—']}))}/>}</>:<p>Thông tin cá nhân học sinh chỉ hiển thị khi tài khoản được phân công lớp.</p>}</>:!error?<p>Không có lớp để xem.</p>:null}
      </>:tab==='manage'?<><div style={flex}>{search}</div>{busy?<p>Đang tải dữ liệu…</p>:<Table columns={['Lớp','Loại lớp','Môn','Giáo viên','Phòng','Sĩ số thực tế','Trạng thái','Chi tiết']} rows={filteredClasses.map(c=>({key:c.id,cells:[c.class_name,type(c.class_type),c.subject,c.teacher_name,c.room,c.member_count,c.active?'Hoạt động':'Ngừng hoạt động',<button className="ae-button" type="button" onClick={()=>openClass(c)}>Xem</button>]}))}/>}</>:tab==='history'?<><div style={flex}>{monthInput}{search}</div>{busy?<p>Đang tải dữ liệu…</p>:<Table columns={['Ngày','Lớp','Môn','Giáo viên','Trạng thái','Sĩ số','Có mặt','Vắng','Chi tiết']} rows={filteredSessions.map(s=>({key:s.id,cells:[s.attendance_date,s.class_name,s.subject,s.teacher_name,status(s.session_status),s.total_students,s.present_count,s.absent_count,<button className="ae-button" type="button" onClick={()=>openClass(null,s)}>Xem</button>]}))}/>}</>:tab==='report'?<><div style={flex}>{monthInput}<label style={field}>Thống kê theo<select value={dimension} onChange={e=>setDimension(e.target.value)}><option value="teacher">Giáo viên</option><option value="class">Lớp</option></select></label>{search}</div>{busy?<p>Đang tải báo cáo…</p>:<Table columns={[dimension==='teacher'?'Giáo viên':'Lớp','Buổi đã chốt','Số tiết','Lượt học sinh','Có mặt','Vắng']} rows={report.filter(r=>matches(r.key)).map(r=>({key:r.key,cells:[r.key,r.sessions,r.periods.toLocaleString('vi-VN'),r.total,r.present,r.absent]}))}/>}<p>Thống kê từ các buổi đã chốt của lớp phụ đạo và bồi dưỡng trong tháng đã chọn.</p></>:null}
      </section>}</>}
    </main></section></div>;
}
