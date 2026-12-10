CREATE OR REPLACE FUNCTION private.bes_viewer_supplemental_attendance(p_from date DEFAULT CURRENT_DATE, p_to date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  IF NOT private.bes_default_attendance_viewer() THEN RAISE EXCEPTION 'Không có quyền xem.' USING ERRCODE='42501'; END IF;
  if p_to < p_from then raise exception 'Khoảng ngày không hợp lệ.'; end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id',s.id,
        'groupId',s.group_id,
        'kind',s.kind,
        'title',s.title,
        'groupName',g.group_name,
        'attendanceDate',s.attendance_date,
        'subject',s.subject,
        'teacherId',s.teacher_id,
        'teacherName',s.teacher_name,
        'teacherEmail',null,
        'room',s.room,
        'startTime',to_char(s.start_time,'HH24:MI'),
        'endTime',to_char(s.end_time,'HH24:MI'),
        'timeRange',to_char(s.start_time,'HH24:MI')||'–'||to_char(s.end_time,'HH24:MI'),
        'status',s.status,
        'participantCount',case
          when s.kind='recurring' and s.status in ('scheduled','in_progress') then (
            select count(distinct private.bes_supplemental_canonical_key(m.student_id))
            from public.bes_supplemental_group_memberships m
            join public.bes_supplemental_students st on st.id=m.student_id and st.active=true
            where m.group_id=s.group_id
              and m.effective_from<=s.attendance_date
              and (m.effective_until is null or m.effective_until>=s.attendance_date)
          )
          else (
            select count(*)
            from public.bes_supplemental_session_participants p
            where p.session_id=s.id
          )
        end,
        'rosterFrozenAt',s.roster_frozen_at,
        'sessionNote', null,
        'proofPath', null
      ) order by s.attendance_date,s.start_time,s.title
    )
    from public.bes_supplemental_sessions s
    left join public.bes_supplemental_groups g on g.id=s.group_id
    where s.attendance_date between p_from and p_to
      and (s.group_id is null or (g.id is not null and g.active = true and g.archived_at is null))
  ),'[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION private.bes_viewer_supplemental_classes(p_include_archived boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  IF NOT private.bes_default_attendance_viewer() THEN RAISE EXCEPTION 'Không có quyền xem.' USING ERRCODE='42501'; END IF;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'className', g.group_name,
        'groupName', g.group_name,
        'subject', g.subject,
        'gradeLevel', g.grade_level,
        'room', g.room,
        'startDate', g.start_date,
        'endDate', g.end_date,
        'weekdays', to_jsonb(g.weekdays),
        'startTime', to_char(g.start_time, 'HH24:MI'),
        'endTime', to_char(g.end_time, 'HH24:MI'),
        'active', g.active,
        'note', null,
        'archivedAt', g.archived_at,
        'archivedBy', g.archived_by,
        'teachers', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', t.id,
            'teacherId', t.teacher_id,
            'fullName', t.teacher_name,
            'email', null,
            'position', t.position
          ) order by t.position, t.teacher_name)
          from public.bes_supplemental_group_teachers t
          where t.group_id = g.id
        ), '[]'::jsonb),
        'members', coalesce((
          select jsonb_agg(jsonb_build_object(
            'membershipId', lm.membership_id,
            'studentId', lm.student_id,
            'studentCode', lm.student_code,
            'fullName', lm.full_name,
            'schoolClassName', lm.school_class_name,
            'effectiveFrom', lm.effective_from,
            'effectiveUntil', lm.effective_until,
            'removalReason', null,
            'status', case when lm.effective_until is null and lm.student_active then 'active' else 'stopped' end
          ) order by lm.full_name, lm.student_code)
          from (
            select distinct on (m.student_id)
              m.id membership_id,
              m.student_id,
              st.student_code,
              st.full_name,
              st.school_class_name,
              st.active student_active,
              m.effective_from,
              m.effective_until,
              m.removal_reason
            from public.bes_supplemental_group_memberships m
            join public.bes_supplemental_students st on st.id = m.student_id
            where m.group_id = g.id
            order by m.student_id, m.effective_from desc, m.created_at desc
          ) lm
        ), '[]'::jsonb),
        'activeStudentCount', (
          select count(distinct m.student_id)
          from public.bes_supplemental_group_memberships m
          join public.bes_supplemental_students st on st.id = m.student_id
          where m.group_id = g.id
            and m.effective_until is null
            and st.active = true
        ),
        'nextSession', (
          select jsonb_build_object(
            'id', s.id,
            'date', s.attendance_date,
            'status', s.status,
            'startTime', to_char(s.start_time, 'HH24:MI'),
            'endTime', to_char(s.end_time, 'HH24:MI')
          )
          from public.bes_supplemental_sessions s
          where s.group_id = g.id
            and s.kind = 'recurring'
            and s.status in ('scheduled', 'in_progress')
            and s.attendance_date >= current_date
          order by s.attendance_date, s.start_time
          limit 1
        )
      )
      order by (g.archived_at is not null), g.active desc, g.group_name
    )
    from public.bes_supplemental_groups g
    where coalesce(p_include_archived, true) or g.archived_at is null
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION private.bes_viewer_supplemental_history(p_from date DEFAULT (CURRENT_DATE - 31), p_to date DEFAULT CURRENT_DATE, p_query text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
begin
  IF NOT private.bes_default_attendance_viewer() THEN RAISE EXCEPTION 'Không có quyền xem.' USING ERRCODE='42501'; END IF;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'activityType', 'supplemental',
      'kind', s.kind,
      'title', s.title,
      'groupName', g.group_name,
      'date', s.attendance_date,
      'subject', s.subject,
      'teacherName', s.teacher_name,
      'room', s.room,
      'timeRange', to_char(s.start_time,'HH24:MI') || '–' || to_char(s.end_time,'HH24:MI'),
      'lessonPeriods', coalesce(s.lesson_periods, 1),
      'status', s.status,
      'cancellationReason', null,
      'totalStudents', s.total_students,
      'presentCount', s.present_count,
      'absentCount', s.absent_count,
      'tardyCount', s.tardy_count,
      'checkedByName', s.checked_by_name,
      'sessionNote', null,
      'proofPath', null,
      'participants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'studentId', p.student_id,
          'canonicalStudentKey', p.canonical_student_key,
          'studentCode', p.student_code_snapshot,
          'fullName', p.full_name_snapshot,
          'schoolClassName', p.school_class_snapshot,
          'status', p.attendance_status,
          'absenceReasonCode', null,
          'absenceNote', null
        ) order by p.full_name_snapshot)
        from public.bes_supplemental_session_participants p
        where p.session_id = s.id
      ), '[]'::jsonb)
    ) order by s.attendance_date desc, s.start_time desc)
    from public.bes_supplemental_sessions s
    left join public.bes_supplemental_groups g on g.id = s.group_id
    where s.attendance_date between p_from and p_to
      and s.status in ('confirmed','cancelled')
      and (
        v_q = ''
        or lower(s.title) like '%' || v_q || '%'
        or lower(s.subject) like '%' || v_q || '%'
        or lower(s.teacher_name) like '%' || v_q || '%'
        or lower(coalesce(g.group_name,'')) like '%' || v_q || '%'
        or exists (
          select 1 from public.bes_supplemental_session_participants p
          where p.session_id = s.id and lower(p.full_name_snapshot) like '%' || v_q || '%'
        )
      )
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION private.bes_viewer_workspace_read(p_kind text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT private.bes_default_attendance_viewer() THEN RAISE EXCEPTION 'Không có quyền xem.' USING ERRCODE='42501'; END IF;
 IF p_kind='classes' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.class_name,x.id),'[]'::jsonb) INTO result FROM (
 SELECT c.id,c.class_name,c.class_type,c.subject,c.grade_level,c.active,c.room,c.weekdays,c.time_range,c.teacher_name,c.expected_student_count,c.school_year,c.source_key,c.periods_per_week,
 (SELECT count(*) FROM public.bes_extra_class_members m WHERE m.class_id=c.id AND m.active) member_count,
 private.attendance_can_read_class(c.id) AND private.attendance_can_read_details() can_view_details,
 (SELECT coalesce(jsonb_agg(t.teacher_name ORDER BY t.position),'[]'::jsonb) FROM public.bes_extra_class_teachers t WHERE t.class_id=c.id) teacher_names
 FROM public.bes_extra_classes c) x;
 ELSIF p_kind='sessions' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.checked_at DESC NULLS LAST,x.id DESC),'[]'::jsonb) INTO result FROM (
 SELECT s.id,s.class_id,s.class_name,s.class_type,s.subject,s.teacher_name,s.attendance_date,s.checked_at,s.session_status,s.lesson_periods,s.teaching_room,s.teaching_time_range,s.total_students,s.present_count,s.absent_count,s.checked_by_name, CASE WHEN private.attendance_can_read_class(s.class_id) THEN s.note ELSE NULL END AS note, CASE WHEN private.attendance_can_read_class(s.class_id) THEN s.cancellation_reason ELSE NULL END AS cancellation_reason, CASE WHEN private.attendance_can_read_class(s.class_id) THEN s.proof_path ELSE NULL END AS proof_path,
 (SELECT count(*) FROM public.bes_extra_attendance_records r WHERE r.session_id=s.id AND r.status='late') late_count,
 private.attendance_can_read_class(s.class_id) AND private.attendance_can_read_details() can_view_details
 FROM public.bes_extra_attendance_sessions s ORDER BY s.checked_at DESC NULLS LAST,s.id DESC LIMIT 400 OFFSET greatest(0,p_offset)) x;
 ELSIF p_kind='archive' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
 SELECT a.id archive_id,a.source_type,a.class_name,a.subject,a.teacher_name,a.attendance_date,a.archived_at,a.delete_request_status,false can_review FROM public.bes_attendance_archive a
 ) x;
 ELSIF p_kind='class_archive' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO result FROM (
 SELECT a.id archive_id,a.class_type,a.class_name,a.subject,a.grade_level,a.school_year,a.member_count,a.teacher_count,a.session_count,a.record_count,a.archived_at,a.delete_request_status,false can_review FROM public.bes_extra_class_archive a
 ) x;
 ELSIF p_kind='supplemental' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."className"),'[]'::jsonb) INTO result FROM (
 SELECT g.id,g.group_name "className",g.subject,g.grade_level "gradeLevel",g.room,g.active,g.archived_at "archivedAt",g.weekdays,g.start_time "startTime",g.end_time "endTime",g.teacher_name "teacherName",
 (SELECT count(*) FROM public.bes_supplemental_group_memberships m WHERE m.group_id=g.id AND m.effective_from<=current_date AND (m.effective_until IS NULL OR m.effective_until>=current_date)) "activeStudentCount",
 (SELECT jsonb_build_object('id',s.id,'date',s.attendance_date,'startTime',s.start_time,'endTime',s.end_time) FROM public.bes_supplemental_sessions s WHERE s.group_id=g.id AND s.attendance_date>=current_date ORDER BY s.attendance_date,s.start_time LIMIT 1) "nextSession"
 FROM public.bes_supplemental_groups g) x;
 ELSE RAISE EXCEPTION 'Loại dữ liệu không hợp lệ.' USING ERRCODE='22023';
 END IF;
 RETURN result;
END; $function$;

CREATE OR REPLACE FUNCTION public.bes_viewer_supplemental_classes(p_include_archived boolean DEFAULT true) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.bes_viewer_supplemental_classes(p_include_archived); $$;
REVOKE ALL ON FUNCTION private.bes_viewer_supplemental_classes(boolean),public.bes_viewer_supplemental_classes(boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_viewer_supplemental_classes(boolean),public.bes_viewer_supplemental_classes(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.bes_viewer_supplemental_history(p_from date,p_to date,p_query text DEFAULT '') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.bes_viewer_supplemental_history(p_from,p_to,p_query); $$;
REVOKE ALL ON FUNCTION private.bes_viewer_supplemental_history(date,date,text),public.bes_viewer_supplemental_history(date,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_viewer_supplemental_history(date,date,text),public.bes_viewer_supplemental_history(date,date,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bes_viewer_supplemental_attendance(p_from date,p_to date) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.bes_viewer_supplemental_attendance(p_from,p_to); $$;
REVOKE ALL ON FUNCTION private.bes_viewer_supplemental_attendance(date,date),public.bes_viewer_supplemental_attendance(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_viewer_supplemental_attendance(date,date),public.bes_viewer_supplemental_attendance(date,date) TO authenticated;
