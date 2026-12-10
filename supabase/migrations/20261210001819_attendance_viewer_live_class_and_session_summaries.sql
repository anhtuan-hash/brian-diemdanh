CREATE OR REPLACE FUNCTION private.bes_attendance_viewer_live_data(p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_classes jsonb; v_sessions jsonb;
BEGIN
 IF NOT private.bes_default_attendance_viewer() THEN
   RAISE EXCEPTION 'Không có quyền xem dữ liệu này.' USING ERRCODE='42501';
 END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to-p_from > 31 THEN
   RAISE EXCEPTION 'Khoảng thời gian không hợp lệ.' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.class_name,x.id),'[]'::jsonb) INTO v_classes
 FROM (
   SELECT c.id,c.class_name,c.class_type,c.subject,c.grade_level,c.active,c.room,c.weekdays,c.time_range,c.teacher_name,c.expected_student_count,
     (SELECT count(*) FROM public.bes_extra_class_members m WHERE m.class_id=c.id AND m.active) AS member_count,
     private.attendance_can_read_class(c.id) AND private.attendance_can_read_details() AS can_view_details
   FROM public.bes_extra_classes c
 ) x;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.attendance_date DESC,x.checked_at DESC,x.id),'[]'::jsonb) INTO v_sessions
 FROM (
   SELECT s.id,s.class_id,s.class_name,s.class_type,s.subject,s.teacher_name,s.attendance_date,s.checked_at,s.session_status,s.lesson_periods,s.teaching_room,s.teaching_time_range,s.total_students,s.present_count,s.absent_count
   FROM public.bes_extra_attendance_sessions s
   WHERE s.attendance_date BETWEEN p_from AND p_to
 ) x;
 RETURN jsonb_build_object('classes',v_classes,'sessions',v_sessions);
END;
$$;
CREATE OR REPLACE FUNCTION public.bes_attendance_viewer_live_data(p_from date,p_to date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT private.bes_attendance_viewer_live_data(p_from,p_to); $$;
REVOKE ALL ON FUNCTION private.bes_attendance_viewer_live_data(date,date), public.bes_attendance_viewer_live_data(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_attendance_viewer_live_data(date,date),public.bes_attendance_viewer_live_data(date,date) TO authenticated;
