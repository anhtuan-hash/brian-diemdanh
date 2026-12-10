CREATE OR REPLACE FUNCTION private.bes_viewer_workspace_read(p_kind text,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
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
 SELECT s.id,s.class_id,s.class_name,s.class_type,s.subject,s.teacher_name,s.attendance_date,s.checked_at,s.session_status,s.lesson_periods,s.teaching_room,s.teaching_time_range,s.total_students,s.present_count,s.absent_count,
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
 (SELECT coalesce(max(s.total_students),0) FROM public.bes_supplemental_sessions s WHERE s.group_id=g.id) "lastSessionStudentCount",
 (SELECT jsonb_build_object('id',s.id,'date',s.attendance_date,'startTime',s.start_time,'endTime',s.end_time) FROM public.bes_supplemental_sessions s WHERE s.group_id=g.id AND s.attendance_date>=current_date ORDER BY s.attendance_date,s.start_time LIMIT 1) "nextSession"
 FROM public.bes_supplemental_groups g) x;
 ELSE RAISE EXCEPTION 'Loại dữ liệu không hợp lệ.' USING ERRCODE='22023';
 END IF;
 RETURN result;
END; $$;
CREATE OR REPLACE FUNCTION public.bes_viewer_workspace_read(p_kind text,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT private.bes_viewer_workspace_read(p_kind,p_offset); $$;
REVOKE ALL ON FUNCTION private.bes_viewer_workspace_read(text,integer),public.bes_viewer_workspace_read(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_viewer_workspace_read(text,integer),public.bes_viewer_workspace_read(text,integer) TO authenticated;
