import './styles/SupplementalLearning.css';
import './styles/SupplementalWorkspaceUnified.css';
import { readSheet } from 'read-excel-file/browser';
import { ensureRuntimeReady, getRuntimeClient, getRuntimeState, subscribeRuntime } from './services/runtime/core.js';
import { canManageSupplementalLearning } from './supplementalAccess.js';
import { hasAttendanceTabAccess } from './utils/permissions.js';
import { isDefaultAttendanceReadOnly, withAttendanceReadOnlyAccess } from './utils/attendanceReadonlyAccess.js';
import {
  deleteSupplementalClass,
  loadSupplementalClasses,
  setSupplementalClassMemberStatus,
  upsertSupplementalClass,
  upsertSupplementalClassMember,
} from './attendance/supplementalLearningApi.js';

const INSTALL_KEY = '__besSupplementalLearningAdminInstalled';
const HOST_ID = 'bes-supplemental-learning-admin';
let runtime = null;
let client = null;
let classes = [];
let classLoadState = 'idle';
let classLoadRequest = 0;
let busy = false;
let message = '';
let observer = null;
let classQuery = '';
let selectedClassId = '';
let creatingClass = false;
let returnAttendanceHash = '#/attendance';

const canManage = () => canManageSupplementalLearning(runtime || {});
const readOnly = () => isDefaultAttendanceReadOnly(runtime?.profile);
const canBrowse = () => canManage() || readOnly();
const today = () => new Date().toISOString().slice(0, 10);
const fold = (value) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
function plusMonths(months = 10) { const d = new Date(); d.setMonth(d.getMonth() + months); return d.toISOString().slice(0, 10); }
function weekdayLabel(day) { return Number(day) === 7 ? 'CN' : `Thứ ${Number(day) + 1}`; }
function scheduleLabel(item = {}) {
  return `${(item.weekdays || []).map(weekdayLabel).join(', ') || 'Chưa có lịch'} · ${item.startTime && item.endTime ? `${item.startTime}–${item.endTime}` : 'Chưa có giờ'}`;
}
function teacherNames(item = {}) { return (item.teachers || []).map((t) => t.fullName || t.teacherName || '').filter(Boolean).join(', ') || 'Chưa phân công'; }
function setMessage(text = '', tone = 'ok') {
  message = text;
  const node = document.querySelector('.bes-supplemental-message');
  if (node) { node.textContent = text; node.dataset.tone = tone; }
  else if (document.getElementById(HOST_ID)) renderPanel();
}

async function reload({ keepSelection = true } = {}) {
  if (!client || !canBrowse()) return;
  const request = ++classLoadRequest;
  classLoadState = 'loading';
  renderPanel();
  try {
    const next = readOnly() ? await client.rpc('bes_viewer_supplemental_classes',{p_include_archived:true}).then(({data,error})=>{if(error)throw error;return data||[];}) : await loadSupplementalClasses(client, { includeArchived: true });
    if (request !== classLoadRequest || !canBrowse()) return;
    classes = next;
    classLoadState = 'ready';
    if (keepSelection && selectedClassId && !classes.some((item) => item.id === selectedClassId)) selectedClassId = '';
    renderPanel();
  } catch (error) {
    if (request !== classLoadRequest || !canBrowse()) return;
    classLoadState = 'error';
    setMessage(error?.message || 'Không thể tải dữ liệu Lớp học bổ sung.', 'error');
    renderPanel();
  }
}

let routeRestoreQueued = false;
function shouldRestoreSupplementalRoute() {
  return Boolean(document.querySelector('.attendance-shell.is-standalone'))
    && window.location.hash.split('?')[0] === '#/attendance'
    && new URLSearchParams(window.location.hash.split('?')[1] || '').get('tab') === 'supplemental';
}
function restoreSupplementalRoute() {
  if (!canManage() || !shouldRestoreSupplementalRoute() || document.getElementById(HOST_ID) || routeRestoreQueued) return;
  routeRestoreQueued = true;
  queueMicrotask(() => {
    routeRestoreQueued = false;
    if (canManage() && shouldRestoreSupplementalRoute() && document.querySelector('.bes-supplemental-nav-tab')
      && !document.getElementById(HOST_ID)) openPanel();
  });
}
function ensureLauncher() {
  const tabs = document.querySelector('.attendance-tabs');
  if (readOnly()) { document.querySelector('.bes-supplemental-nav-tab')?.remove(); return; }
  if (!tabs || !canManage()) {
    document.querySelector('.bes-supplemental-nav-tab')?.remove();
    document.getElementById(HOST_ID)?.remove();
    return;
  }
  if (tabs.querySelector('.bes-supplemental-nav-tab')) { restoreSupplementalRoute(); return; }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'bes-supplemental-nav-tab';
  button.dataset.besKeepSearch = 'true';
  button.innerHTML = '<span aria-hidden="true">＋</span><span>Học bổ sung</span>';
  button.addEventListener('click', openPanel);
  const report = [...tabs.querySelectorAll('button')].find((item) => /báo cáo|report/i.test(item.textContent || ''));
  const archive = [...tabs.querySelectorAll('button')].find((item) => /kho lưu trữ/i.test(item.textContent || ''));
  const nextTab = report || archive;
  if (nextTab) nextTab.insertAdjacentElement('beforebegin', button); else tabs.append(button);
  restoreSupplementalRoute();
}

function openPanel() {
  if (!canBrowse()) return;
  if (document.querySelector('.attendance-shell.is-standalone') && window.location.hash.split('?')[0] === '#/attendance') {
    if (!shouldRestoreSupplementalRoute()) returnAttendanceHash = window.location.hash;
    window.history.replaceState(null, '', '#/attendance?tab=supplemental');
  }
  let host = document.getElementById(HOST_ID);
  if (!host) { host = document.createElement('div'); host.id = HOST_ID; document.body.append(host); }
  message = '';
  void reload();
}
function closePanel() {
  const host = document.getElementById(HOST_ID);
  // A pending observer can otherwise reopen the editor from its old deep link.
  if (host && shouldRestoreSupplementalRoute()) {
    window.history.replaceState(null, '', returnAttendanceHash);
  }
  host?.remove();
  classLoadRequest += 1;
  classLoadState = 'idle';
  returnAttendanceHash = '#/attendance';
  selectedClassId = '';
  creatingClass = false;
}

function emptyClass() {
  return { id: '', className: '', subject: '', gradeLevel: '', room: '', startDate: today(), endDate: plusMonths(), weekdays: [2], startTime: '16:40', endTime: '17:15', note: '', active: true, teachers: [], members: [] };
}
function weekdayChecks(selected = [2]) {
  const values = new Set((selected || []).map(Number));
  return [1,2,3,4,5,6,7].map((day) => `<label class="bes-supplemental-day"><input type="checkbox" name="weekday" value="${day}" ${values.has(day) ? 'checked' : ''}><span>${weekdayLabel(day)}</span></label>`).join('');
}
function teacherRow(teacher = {}, index = 0) {
  return `<div class="bes-supplemental-teacher-row" data-teacher-row><label>Họ và tên<input name="teacherName" value="${esc(teacher.fullName || teacher.teacherName || '')}" placeholder="Họ tên giáo viên"></label><label>Email<input name="teacherEmail" type="email" value="${esc(teacher.email || teacher.teacherEmail || '')}" placeholder="Không bắt buộc"></label><button type="button" class="is-danger-quiet" data-remove-teacher aria-label="Xóa giáo viên ${index + 1}">Xóa</button></div>`;
}
function classSearchText(item) {
  return fold([item.className, item.subject, item.gradeLevel, item.room, teacherNames(item), ...(item.members || []).map((m) => `${m.fullName} ${m.studentCode} ${m.schoolClassName}`)].join(' '));
}

function headerColumn(headers, aliases) {
  const normalized = headers.map((value) => fold(value));
  return normalized.findIndex((value) => aliases.some((alias) => value === alias || value.includes(alias)));
}
function parseImportedMembers(rows = []) {
  const source = Array.isArray(rows) ? rows : [];
  const headerIndex = source.slice(0, 12).findIndex((row) => Array.isArray(row) && headerColumn(row, ['ho va ten', 'ho ten', 'ten hoc sinh', 'student name', 'full name']) >= 0);
  if (headerIndex < 0) throw new Error('Không tìm thấy cột Họ và tên trong file Excel.');
  const headers = source[headerIndex] || [];
  const nameIndex = headerColumn(headers, ['ho va ten', 'ho ten', 'ten hoc sinh', 'student name', 'full name']);
  const codeIndex = headerColumn(headers, ['ma hoc sinh', 'ma hs', 'mshs', 'student code']);
  const classIndex = headerColumn(headers, ['lop chinh khoa', 'lop', 'school class', 'class']);
  const seen = new Set();
  const members = [];
  for (const row of source.slice(headerIndex + 1)) {
    if (!Array.isArray(row)) continue;
    const fullName = String(row[nameIndex] ?? '').trim();
    if (!fullName) continue;
    const studentCode = codeIndex >= 0 ? String(row[codeIndex] ?? '').trim() : '';
    const schoolClassName = classIndex >= 0 ? String(row[classIndex] ?? '').trim() : '';
    const key = studentCode ? `code:${fold(studentCode)}` : `name:${fold(fullName)}|${fold(schoolClassName)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    members.push({ fullName, studentCode, schoolClassName });
  }
  if (!members.length) throw new Error('File Excel không có học sinh hợp lệ để thêm.');
  return members;
}

function classCards(editorial) {
  if (classLoadState === 'loading') return '<p class="bes-supplemental-empty" role="status">Đang tải lớp học bổ sung…</p>';
  if (classLoadState === 'error') return '<p class="bes-supplemental-empty"><button type="button" data-action="reload-classes">Tải lại danh sách</button></p>';
  const q = fold(classQuery);
  const rows = classes.filter((item) => !item.archivedAt && (!q || classSearchText(item).includes(q)));
  if (!rows.length && editorial) return `<div class="bes-supplemental-empty-state" role="status">
    <svg aria-hidden="true" viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-width="4">
      <path d="M52 8H14v80h44M52 8l22 22v24M52 8v22h22M26 38h17m-17 12h27m-27 12h17"/>
      <path d="M74 59v31M59 75h31" stroke="#bb291c" stroke-width="6"/>
    </svg>
    <strong>${q ? 'Không tìm thấy lớp phù hợp' : 'Chưa có lớp học bổ sung'}</strong>
    <span>${q ? 'Thử tìm bằng tên lớp, môn học hoặc giáo viên khác.' : 'Tạo lớp để lên lịch và điểm danh.'}</span>
  </div>`;
  if (!rows.length) return `<div class="bes-supplemental-empty-state"><span class="bes-supplemental-empty-state__icon" aria-hidden="true"><svg viewBox="0 0 48 48" width="48" height="48" fill="none"><rect x="8" y="8" width="32" height="32" rx="9" fill="#eaf2ff"/><path d="M16 18h16M16 24h10M16 30h7" stroke="#4b85d8" stroke-width="2.2" stroke-linecap="round"/><path d="M32 27v10m-5-5h10" stroke="#1767cf" stroke-width="2.6" stroke-linecap="round"/></svg></span><strong>${q ? 'Không tìm thấy lớp phù hợp' : 'Chưa có lớp học bổ sung'}</strong><span>${q ? 'Thử thay đổi từ khóa tìm kiếm để xem các lớp khác.' : 'Chọn “Tạo lớp học bổ sung” để bắt đầu quản lý lịch học và điểm danh.'}</span></div>`;
  return `<div class="bes-supplemental-class-grid">${rows.map((item) => {
    const next = item.nextSession || null;
    return `<article class="bes-supplemental-class-card"><header><div><span class="bes-supplemental-source-badge">LỚP HỌC BỔ SUNG</span><h3>${esc(item.className || item.groupName)}</h3><p>${esc(item.subject)} · Khối ${esc(item.gradeLevel || '—')}</p></div><span class="bes-supplemental-status ${item.active === false ? 'is-paused' : ''}">${item.active === false ? 'Tạm dừng' : 'Đang hoạt động'}</span></header><div class="bes-supplemental-class-meta"><span><b>Phòng</b>${esc(item.room || 'Chưa xếp')}</span><span><b>Lịch học</b>${esc(scheduleLabel(item))}</span><span><b>Giáo viên</b>${esc(teacherNames(item))}</span><span><b>Học sinh</b>${Number(item.activeStudentCount || 0)} đang học</span></div>${next ? `<p class="bes-supplemental-next-session"><b>Buổi kế tiếp:</b> ${esc(next.date)} · ${esc(next.startTime)}–${esc(next.endTime)}</p>` : '<p class="bes-supplemental-next-session is-muted">Chưa có buổi sắp tới.</p>'}<footer><button type="button" class="is-primary" data-action="manage-class" data-id="${esc(item.id)}">Quản lý</button><button type="button" data-action="attendance" data-id="${esc(item.id)}" data-session="${esc(next?.id || '')}" ${next ? '' : 'disabled'}>Điểm danh</button><button type="button" data-action="history" data-id="${esc(item.id)}">Lịch sử</button><button type="button" class="is-danger-quiet" data-action="delete-class" data-id="${esc(item.id)}">Xóa lớp</button></footer></article>`;
  }).join('')}</div>`;
}
function archivedClasses() {
  const rows = classes.filter((item) => item.archivedAt);
  if (!rows.length) return '';
  return `<details class="bes-supplemental-archive"><summary>Lớp đã lưu trữ (${rows.length})</summary><div>${rows.map((item) => `<article><span><b>${esc(item.className || item.groupName)}</b><small>${esc(item.subject)} · ${esc(item.archivedAt || '')}</small></span><button type="button" data-action="history" data-id="${esc(item.id)}">Xem lịch sử</button><button type="button" class="is-danger-quiet" data-action="delete-class" data-id="${esc(item.id)}">Xóa vĩnh viễn</button></article>`).join('')}</div></details>`;
}
function memberRows(item) {
  if (!(item.members || []).length) return '<p class="bes-supplemental-empty">Chưa có học sinh trong lớp.</p>';
  return `<div class="bes-supplemental-member-list">${item.members.map((member) => {
    const active = member.status === 'active';
    return `<article class="bes-supplemental-member-row"><div><strong>${esc(member.fullName)}</strong><small>${esc(member.studentCode || 'Không mã')} · ${esc(member.schoolClassName || 'Chưa lớp chính khóa')}</small></div><span class="bes-supplemental-member-status ${active ? 'is-active' : 'is-stopped'}">${active ? 'Đang học' : 'Ngừng học'}</span><div class="bes-supplemental-member-actions">${active ? `<details><summary>Sửa</summary><form data-form="edit-member" data-student="${esc(member.studentId)}"><input name="fullName" value="${esc(member.fullName)}" required><input name="studentCode" value="${esc(member.studentCode || '')}" placeholder="Mã học sinh"><input name="schoolClassName" value="${esc(member.schoolClassName || '')}" placeholder="Lớp chính khóa"><button type="submit">Lưu</button></form></details>` : ''}<button type="button" data-action="member-status" data-student="${esc(member.studentId)}" data-active="${active ? 'false' : 'true'}">${active ? 'Chuyển sang Ngừng học' : 'Kích hoạt lại'}</button></div></article>`;
  }).join('')}</div>`;
}
function classEditor(item) {
  const isNew = !item.id;
  const teachers = item.teachers?.length ? item.teachers : [{}];
  return `<div class="bes-supplemental-class-editor">
    <header class="bes-supplemental-editor-heading">
      <div>${isNew ? '' : '<span>QUẢN LÝ LỚP</span>'}<h3>${isNew ? 'Tạo lớp học bổ sung' : esc(item.className || item.groupName)}</h3></div>
      <button type="button" data-action="back-to-classes">← Danh sách lớp</button>
    </header>
    <form class="bes-supplemental-class-form" data-form="class">
      <section class="bes-supplemental-editor-card">
        <header><h4>Thông tin lớp</h4></header>
        <div class="bes-supplemental-form-grid">
          <label>Tên lớp<input name="className" value="${esc(item.className || item.groupName || '')}" required></label>
          <label>Môn học<input name="subject" value="${esc(item.subject || '')}" required></label>
          <label>Khối<input name="gradeLevel" value="${esc(item.gradeLevel || '')}" placeholder="10, 11 hoặc 12" required></label>
          <label>Phòng học<input name="room" value="${esc(item.room || '')}" placeholder="Không bắt buộc"></label>
          <label>Từ ngày<input name="startDate" type="date" value="${esc(item.startDate || today())}" required></label>
          <label>Đến ngày<input name="endDate" type="date" value="${esc(item.endDate || plusMonths())}" required></label>
          <label>Giờ bắt đầu<input name="startTime" type="time" value="${esc(item.startTime || '16:40')}" required></label>
          <label>Giờ kết thúc<input name="endTime" type="time" value="${esc(item.endTime || '17:15')}" required></label>
        </div>
        <fieldset class="bes-supplemental-weekdays"><legend>Ngày học trong tuần</legend><div>${weekdayChecks(item.weekdays || [2])}</div></fieldset>
        <label>Ghi chú<textarea name="note" rows="3" placeholder="Không bắt buộc">${esc(item.note || '')}</textarea></label>
        <label class="bes-supplemental-switch"><input type="checkbox" name="active" ${item.active !== false ? 'checked' : ''}><span>Lớp đang hoạt động</span></label>
      </section>
      <section class="bes-supplemental-editor-card">
        <header><div><h4>Giáo viên phụ trách</h4><p>Thông tin phụ trách không tự cấp quyền truy cập Học bổ sung.</p></div><button type="button" data-add-teacher>+ Thêm giáo viên</button></header>
        <div class="bes-supplemental-teacher-list" data-teacher-list>${teachers.map(teacherRow).join('')}</div>
      </section>
      ${isNew ? '<p class="bes-supplemental-editor-hint">Sau khi lưu lớp, thầy cô có thể thêm học sinh.</p>' : ''}
      <div class="bes-supplemental-savebar">
        <p data-class-feedback role="alert"></p>
        <div>
          <button type="button" data-action="back-to-classes">Hủy</button>
          <button class="is-primary" type="submit" ${busy ? 'disabled' : ''}>${isNew ? 'Tạo lớp học bổ sung' : 'Lưu thay đổi'}</button>
        </div>
      </div>
    </form>
    ${isNew ? '' : `<section class="bes-supplemental-editor-card bes-supplemental-students-card">
      <header><div><h4>Học sinh</h4><p>Quản lý danh sách riêng của lớp và trạng thái đang học/ngừng học.</p></div><div><span>${Number(item.activeStudentCount || 0)} đang học</span><label class="bes-supplemental-import-members">Tải file Excel<input type="file" data-import-members accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label></div></header>
      <form class="bes-supplemental-add-member" data-form="add-member">
        <label>Họ và tên<input name="fullName" required placeholder="Họ tên học sinh"></label>
        <label>Mã học sinh<input name="studentCode" placeholder="Không bắt buộc"></label>
        <label>Lớp chính khóa<input name="schoolClassName" placeholder="VD: 12.6"></label>
        <button class="is-primary" type="submit" ${busy ? 'disabled' : ''}>+ Thêm học sinh</button>
      </form>
      ${memberRows(item)}
    </section>`}
  </div>`;
}

function renderPanel() {
  const host = document.getElementById(HOST_ID);
  if (!host || !canBrowse()) return;
  const editorial = Boolean(document.querySelector('.attendance-shell.is-standalone'));
  const canReadHistory = hasAttendanceTabAccess(withAttendanceReadOnlyAccess(runtime?.profile), 'history');
  const selected = creatingClass && !readOnly() ? emptyClass() : classes.find((item) => item.id === selectedClassId) || null;
  const classCount = classLoadState === 'ready' ? classes.filter((item) => !item.archivedAt).length : '—';
  const title = editorial
    ? `<div class="attendance-editorial-heading"><h1>Học bổ sung</h1><dl class="attendance-editorial-heading__metrics" aria-live="polite"><div class="is-primary"><dt>Lớp học</dt><dd>${classCount}</dd></div></dl></div>`
    : `<div class="bes-supplemental-header__identity"><div><h2>Học bổ sung</h2><p>Quản lý lớp, giáo viên, học sinh và các buổi học bổ sung.</p></div></div>`;
  const activity = editorial && canReadHistory ? `<nav class="attendance-editorial-activity" aria-label="Loại hoạt động">
    <strong>Loại hoạt động</strong>
    <button type="button" data-history-type="all" title="Xem lịch sử tất cả hoạt động">Tất cả</button>
    <button type="button" data-history-type="remedial" title="Xem lịch sử Phụ đạo">Phụ đạo</button>
    <button type="button" data-history-type="gifted" title="Xem lịch sử Bồi dưỡng">Bồi dưỡng</button>
    <span aria-current="page">Học bổ sung</span>
  </nav>` : '';
  const home = `<section class="bes-supplemental-class-home">${activity}
    <div class="bes-supplemental-class-toolbar">
      <label><span>Tìm lớp</span><input type="search" data-class-search value="${esc(classQuery)}" placeholder="Tên lớp, môn, giáo viên, học sinh"></label>
      <button class="is-primary" type="button" data-action="create-class">+ Tạo lớp học bổ sung</button>
    </div>
    <div class="bes-supplemental-list-heading"><h3>Danh sách lớp học bổ sung</h3><span>${classCount} lớp</span></div>
    ${classCards(editorial)}${classLoadState === 'ready' ? archivedClasses() : ''}
  </section>`;
  host.innerHTML = `<section class="bes-supplemental-dialog bes-supplemental-admin-workspace ${editorial ? 'attendance-editorial-supplemental' : ''}">
    <header class="bes-supplemental-header">${title}
      <div class="bes-supplemental-header__aside"><button type="button" data-action="close" aria-label="Đóng Học bổ sung">×</button></div>
    </header>
    ${message ? `<div class="bes-supplemental-message" role="status" data-tone="${classLoadState === 'error' ? 'error' : 'ok'}">${esc(message)}</div>` : ''}
    <main class="bes-supplemental-main">${selected ? classEditor(selected) : home}</main>
  </section>`;
  if(readOnly()) {
    host.querySelectorAll('[data-action="create-class"],[data-action="delete-class"],[data-action="attendance"],[data-action="member-status"],[data-add-teacher],[data-remove-teacher],form button[type="submit"],form input,form textarea,form select,[data-import-members]').forEach(b=>{b.disabled=true;});
    host.querySelectorAll('[data-action="manage-class"]').forEach(b=>{b.textContent='Xem chi tiết';b.addEventListener('click',()=>{selectedClassId=b.dataset.id||'';creatingClass=false;renderPanel();});});
    host.querySelectorAll('[data-action="back-to-classes"]').forEach(b=>b.addEventListener('click',()=>{selectedClassId='';creatingClass=false;renderPanel();}));
    host.querySelectorAll('[data-action="history"]').forEach(b=>b.addEventListener('click',()=>{const item=classes.find(c=>c.id===b.dataset.id);if(item)openHistory(item);}));
    host.querySelectorAll('form').forEach(f=>f.addEventListener('submit',e=>e.preventDefault()));
    host.querySelector('[data-action="close"]')?.addEventListener('click',()=>{closePanel();window.location.hash='#/attendance?tab=calendar';});
    host.querySelector('[data-action="reload-classes"]')?.addEventListener('click',()=>void reload());
    host.querySelectorAll('[data-history-type]').forEach(b=>b.addEventListener('click',()=>openHistory(null,b.dataset.historyType)));
    host.querySelector('[data-class-search]')?.addEventListener('input',event=>{classQuery=event.target.value||'';renderPanel();document.querySelector('[data-class-search]')?.focus();});
    return;
  }
  bindPanel(host, selected);
}

function readTeachers(form) {
  return [...form.querySelectorAll('[data-teacher-row]')].map((row) => ({ fullName: row.querySelector('[name="teacherName"]')?.value?.trim() || '', email: row.querySelector('[name="teacherEmail"]')?.value?.trim() || '' })).filter((t) => t.fullName);
}
function classPayload(form, item) {
  const values = new FormData(form);
  return { id: item?.id || null, className: String(values.get('className') || '').trim(), subject: String(values.get('subject') || '').trim(), gradeLevel: String(values.get('gradeLevel') || '').trim(), room: String(values.get('room') || '').trim(), startDate: String(values.get('startDate') || ''), endDate: String(values.get('endDate') || ''), startTime: String(values.get('startTime') || ''), endTime: String(values.get('endTime') || ''), weekdays: [...form.querySelectorAll('input[name="weekday"]:checked')].map((input) => Number(input.value)), note: String(values.get('note') || '').trim(), active: form.querySelector('[name="active"]')?.checked === true, teachers: readTeachers(form) };
}
async function runMutation(task, success, { keepSelection = true } = {}) {
  if (busy || !canManage()) return;
  busy = true;
  renderPanel();
  try { await task(); message = success; await reload({ keepSelection }); }
  catch (error) { setMessage(error?.message || 'Không thể lưu thay đổi.', 'error'); }
  finally { busy = false; renderPanel(); }
}
async function saveClass(form, item) {
  if (busy || !canManage()) return;
  const payload = classPayload(form, item);
  const feedback = form.querySelector('[data-class-feedback]');
  if (!payload.weekdays.length) {
    feedback.textContent = 'Hãy chọn ít nhất một ngày học trong tuần.';
    form.querySelector('[name="weekday"]')?.focus();
    return;
  }

  const submit = form.querySelector('button[type="submit"]');
  const label = submit.textContent;
  const controls = [...form.elements].filter((element) => !element.disabled);
  controls.forEach((element) => { element.disabled = true; });
  feedback.textContent = '';
  submit.textContent = 'Đang lưu…';
  form.setAttribute('aria-busy', 'true');
  busy = true;

  try {
    const saved = await upsertSupplementalClass(client, payload);
    if (!form.isConnected || !canManage()) return;
    selectedClassId = saved?.id || item?.id || '';
    creatingClass = false;
    message = item?.id ? 'Đã lưu thay đổi lớp.' : 'Đã tạo lớp học bổ sung.';
    await reload();
  } catch (error) {
    feedback.textContent = error?.message || 'Không thể lưu thay đổi.';
  } finally {
    busy = false;
    if (form.isConnected) {
      controls.forEach((element) => { element.disabled = false; });
      submit.textContent = label;
      form.removeAttribute('aria-busy');
      submit.focus();
    } else if (document.getElementById(HOST_ID)) {
      renderPanel();
    }
  }
}
async function saveMember(form, classId, studentId = null) {
  const values = new FormData(form);
  await runMutation(() => upsertSupplementalClassMember(client, { groupId: classId, studentId, fullName: String(values.get('fullName') || '').trim(), studentCode: String(values.get('studentCode') || '').trim(), schoolClassName: String(values.get('schoolClassName') || '').trim(), effectiveFrom: today() }), studentId ? 'Đã cập nhật thông tin học sinh.' : 'Đã thêm học sinh vào lớp.');
}
async function importMembersFromFile(file, classId) {
  if (!file || !classId || busy || !canManage()) return;
  busy = true;
  renderPanel();
  try {
    const rows = await readSheet(file);
    const imported = parseImportedMembers(rows);
    const item = classes.find((row) => row.id === classId);
    const existingMembers = item?.members || [];
    let createdCount = 0;
    let updatedCount = 0;
    for (const member of imported) {
      const existing = existingMembers.find((current) => {
        if (member.studentCode && current.studentCode) return fold(member.studentCode) === fold(current.studentCode);
        return fold(member.fullName) === fold(current.fullName) && fold(member.schoolClassName) === fold(current.schoolClassName);
      });
      await upsertSupplementalClassMember(client, {
        groupId: classId,
        studentId: existing?.studentId || null,
        fullName: member.fullName,
        studentCode: member.studentCode,
        schoolClassName: member.schoolClassName,
        effectiveFrom: today(),
      });
      if (existing) updatedCount += 1; else createdCount += 1;
    }
    message = `Đã nhập ${imported.length} học sinh từ ${file.name}: ${createdCount} mới, ${updatedCount} cập nhật.`;
    await reload();
  } catch (error) {
    setMessage(error?.message || 'Không thể import danh sách học sinh Học bổ sung.', 'error');
  } finally {
    busy = false;
    renderPanel();
  }
}
async function changeMemberStatus(classId, studentId, active) {
  await runMutation(() => setSupplementalClassMemberStatus(client, { groupId: classId, studentId, active, effectiveDate: today() }), active ? 'Đã kích hoạt lại học sinh.' : 'Đã chuyển học sinh sang Ngừng học.');
}
async function deleteClass(classId) {
  const item = classes.find((row) => row.id === classId);
  if (!item || !window.confirm(`Xóa vĩnh viễn lớp “${item.className || item.groupName}”? Toàn bộ lịch học, dữ liệu điểm danh và lịch sử của lớp sẽ bị xóa hoàn toàn. Không thể hoàn tác.`)) return;
  await runMutation(async () => { await deleteSupplementalClass(client, classId); selectedClassId = ''; }, 'Đã xóa vĩnh viễn lớp Học bổ sung.', { keepSelection: false });
}
function openAttendance(item, sessionId) {
  if (!sessionId) return window.alert('Lớp chưa có buổi sắp tới để điểm danh.');
  closePanel();
  window.dispatchEvent(new CustomEvent('bes-supplemental-open-rollcall', { detail: { sessionId, classId: item.id } }));
}
function openHistory(item, type = 'supplemental') {
  const historyTab = [...document.querySelectorAll('.attendance-tabs button')].find((button) => /lịch sử|history/i.test(button.textContent || ''));
  if (!historyTab) return;
  closePanel();
  historyTab.click();
  const event = item ? 'bes-supplemental-open-history' : 'bes-attendance-history-filter';
  window.dispatchEvent(new CustomEvent(event, {
    detail: { type, classId: item?.id, className: item?.className || item?.groupName },
  }));
}
function bindTeacherRemove(form) {
  form?.querySelectorAll('[data-remove-teacher]').forEach((button) => {
    button.onclick = () => {
      const rows = form.querySelectorAll('[data-teacher-row]');
      if (rows.length <= 1) rows[0]?.querySelectorAll('input').forEach((input) => { input.value = ''; });
      else button.closest('[data-teacher-row]')?.remove();
    };
  });
}
function bindPanel(host, selected) {
  host.querySelector('[data-action="close"]')?.addEventListener('click', closePanel);
  host.querySelector('[data-action="reload-classes"]')?.addEventListener('click', () => { message = ''; void reload(); });
  host.querySelectorAll('[data-history-type]').forEach((button) => {
    button.addEventListener('click', () => openHistory(null, button.dataset.historyType));
  });
  host.querySelector('[data-class-search]')?.addEventListener('input', (event) => { classQuery = event.target.value || ''; renderPanel(); const next = document.querySelector('[data-class-search]'); next?.focus(); });
  host.querySelector('[data-action="create-class"]')?.addEventListener('click', () => { creatingClass = true; selectedClassId = ''; renderPanel(); });
  host.querySelectorAll('[data-action="back-to-classes"]').forEach((button) => button.addEventListener('click', () => { creatingClass = false; selectedClassId = ''; renderPanel(); }));
  host.querySelectorAll('[data-action="manage-class"]').forEach((button) => button.addEventListener('click', () => { selectedClassId = button.dataset.id || ''; creatingClass = false; renderPanel(); }));
  host.querySelectorAll('[data-action="delete-class"]').forEach((button) => button.addEventListener('click', () => void deleteClass(button.dataset.id)));
  host.querySelectorAll('[data-action="attendance"]').forEach((button) => button.addEventListener('click', () => { const item = classes.find((row) => row.id === button.dataset.id); if (item) openAttendance(item, button.dataset.session); }));
  host.querySelectorAll('[data-action="history"]').forEach((button) => button.addEventListener('click', () => { const item = classes.find((row) => row.id === button.dataset.id); if (item) openHistory(item); }));
  const classForm = host.querySelector('[data-form="class"]');
  classForm?.addEventListener('submit', (event) => { event.preventDefault(); void saveClass(classForm, selected || emptyClass()); });
  classForm?.querySelector('[data-add-teacher]')?.addEventListener('click', () => { const list = classForm.querySelector('[data-teacher-list]'); list?.insertAdjacentHTML('beforeend', teacherRow({}, list.querySelectorAll('[data-teacher-row]').length)); bindTeacherRemove(classForm); });
  bindTeacherRemove(classForm);
  if (selected?.id) {
    host.querySelector('[data-form="add-member"]')?.addEventListener('submit', (event) => { event.preventDefault(); void saveMember(event.currentTarget, selected.id); });
    host.querySelector('[data-import-members]')?.addEventListener('change', (event) => { void importMembersFromFile(event.target.files?.[0], selected.id).finally(() => { event.target.value = ''; }); });
    host.querySelectorAll('[data-form="edit-member"]').forEach((form) => form.addEventListener('submit', (event) => { event.preventDefault(); void saveMember(form, selected.id, form.dataset.student); }));
    host.querySelectorAll('[data-action="member-status"]').forEach((button) => button.addEventListener('click', () => void changeMemberStatus(selected.id, button.dataset.student, button.dataset.active === 'true')));
  }
}
function startObserver() {
  if (observer) return;
  observer = new MutationObserver(ensureLauncher);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  ensureLauncher();
}
async function install() {
  if (window[INSTALL_KEY]) return;
  window[INSTALL_KEY] = true;
  try { await ensureRuntimeReady(); } catch { /* runtime can recover */ }
  runtime = getRuntimeState(); client = getRuntimeClient(); startObserver();
  window.addEventListener('hashchange', () => {
    if (shouldRestoreSupplementalRoute()) restoreSupplementalRoute();
    else if (document.querySelector('.attendance-shell.is-standalone')) closePanel();
  });
  subscribeRuntime((next) => { runtime = next || getRuntimeState(); client = getRuntimeClient(); ensureLauncher(); if (!canBrowse()) closePanel(); });
}
export function openSupplementalViewer(){runtime=getRuntimeState();client=getRuntimeClient();if(readOnly())openPanel();}
export function closeSupplementalViewer(){if(readOnly())closePanel();}
if (typeof window !== 'undefined' && typeof document !== 'undefined') install();
