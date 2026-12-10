CREATE OR REPLACE FUNCTION private.bes_viewer_roster_read(p_kind text,p_session_id uuid DEFAULT NULL,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE result jsonb;
BEGIN
 IF NOT private.bes_default_attendance_viewer() THEN
   RAISE EXCEPTION 'Không có quyền xem.' USING ERRCODE='42501';
 END IF;
 IF p_kind='members' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.student_full_name,x.id),'[]'::jsonb) INTO result FROM (
 SELECT m.id,m.class_id,m.member_key,m.student_code,m.student_full_name,m.school_class_name,m.active,m.joined_at,m.left_at,
 CASE WHEN private.attendance_can_read_class(m.class_id) THEN m.teacher_note ELSE NULL END teacher_note
 FROM public.bes_extra_class_members m
 ORDER BY m.student_full_name,m.id LIMIT 700 OFFSET greatest(0,coalesce(p_offset,0))
 ) x;
 ELSIF p_kind='records' THEN
 IF p_session_id IS NULL AND (p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>92) THEN
 RAISE EXCEPTION 'Khoảng ngày không hợp lệ.' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.student_full_name,x.id),'[]'::jsonb) INTO result FROM (
 SELECT r.id,r.session_id,r.class_id,r.member_id,r.member_key,r.student_code,r.student_full_name,r.school_class_name,r.status,r.recorded_at,
 CASE WHEN private.attendance_can_read_class(r.class_id) THEN r.absence_reason_code ELSE NULL END absence_reason_code,
 CASE WHEN private.attendance_can_read_class(r.class_id) THEN r.absence_note ELSE NULL END absence_note
 FROM public.bes_extra_attendance_records r JOIN public.bes_extra_attendance_sessions s ON s.id=r.session_id
 WHERE (p_session_id IS NOT NULL AND r.session_id=p_session_id) OR (p_session_id IS NULL AND s.attendance_date BETWEEN p_from AND p_to)
 ORDER BY r.student_full_name,r.id LIMIT 700 OFFSET greatest(0,coalesce(p_offset,0))
 ) x;
 ELSE RAISE EXCEPTION 'Loại dữ liệu không hợp lệ.' USING ERRCODE='22023';
 END IF;
 RETURN result;
END; $$;
CREATE OR REPLACE FUNCTION public.bes_viewer_roster_read(p_kind text,p_session_id uuid DEFAULT NULL,p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT private.bes_viewer_roster_read(p_kind,p_session_id,p_from,p_to,p_offset); $$;
REVOKE ALL ON FUNCTION private.bes_viewer_roster_read(text,uuid,date,date,integer),public.bes_viewer_roster_read(text,uuid,date,date,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.bes_viewer_roster_read(text,uuid,date,date,integer),public.bes_viewer_roster_read(text,uuid,date,date,integer) TO authenticated;
