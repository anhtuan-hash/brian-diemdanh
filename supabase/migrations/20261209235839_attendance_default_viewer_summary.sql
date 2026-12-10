CREATE OR REPLACE FUNCTION private.bes_default_attendance_viewer()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.profiles p
   WHERE p.id = (SELECT auth.uid()) AND p.approved
     AND p.role IN ('teacher','department_head')
     AND p.attendance_permissions IS NULL
     AND NOT (coalesce(p.permissions->'allowed','[]'::jsonb) ?| ARRAY[
       'route:attendance','attendance:quick','attendance:manage','attendance:report','attendance:supplemental','attendance:delete'
     ])
 );
$$;

CREATE OR REPLACE FUNCTION private.bes_attendance_viewer_summary(p_kind text, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT private.bes_default_attendance_viewer() THEN
    RAISE EXCEPTION 'Không có quyền xem dữ liệu này.' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'supplemental' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.day DESC NULLS LAST, t.title, t.id), '[]'::jsonb)
    INTO v_result FROM (
      SELECT s.id, 'session'::text AS kind, coalesce(g.group_name, s.subject, 'Học bổ sung') AS title,
        s.subject, s.attendance_date AS day, s.status, s.total_students AS total,
        s.present_count AS present, s.absent_count AS absent
      FROM public.bes_supplemental_sessions s
      LEFT JOIN public.bes_supplemental_groups g ON g.id=s.group_id
      ORDER BY s.attendance_date DESC NULLS LAST, s.id
      LIMIT 100 OFFSET greatest(0,least(coalesce(p_offset,0),100000))
    ) t;
  ELSIF p_kind = 'archive' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.day DESC NULLS LAST, t.title, t.id), '[]'::jsonb)
    INTO v_result FROM (
      SELECT * FROM (
        SELECT a.id, 'session'::text AS kind, a.class_name AS title, a.subject,
          a.attendance_date AS day, a.session_status AS status, NULL::integer AS total,
          NULL::integer AS present, NULL::integer AS absent
        FROM public.bes_attendance_archive a
        UNION ALL
        SELECT a.id, 'class'::text AS kind, a.class_name AS title, a.subject,
          a.archived_at::date AS day, 'archived'::text AS status, a.member_count AS total,
          NULL::integer AS present, NULL::integer AS absent
        FROM public.bes_extra_class_archive a
      ) z ORDER BY z.day DESC NULLS LAST,z.title,z.id
      LIMIT 100 OFFSET greatest(0,least(coalesce(p_offset,0),100000))
    ) t;
  ELSE
    RAISE EXCEPTION 'Loại dữ liệu không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.bes_attendance_viewer_summary(p_kind text,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.bes_attendance_viewer_summary(p_kind,p_offset); $$;

REVOKE ALL ON FUNCTION private.bes_default_attendance_viewer(), private.bes_attendance_viewer_summary(text,integer), public.bes_attendance_viewer_summary(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.bes_attendance_viewer_summary(text,integer),public.bes_attendance_viewer_summary(text,integer) TO authenticated;
