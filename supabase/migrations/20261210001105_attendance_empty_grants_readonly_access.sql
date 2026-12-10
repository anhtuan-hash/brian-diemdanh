CREATE OR REPLACE FUNCTION private.bes_default_attendance_viewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT EXISTS (
   SELECT 1 FROM public.profiles p
   WHERE p.id = (SELECT auth.uid()) AND p.approved
     AND p.role IN ('teacher','department_head')
     AND (cardinality(p.attendance_permissions)=0 OR (
       p.attendance_permissions IS NULL
       AND NOT (coalesce(p.permissions->'allowed','[]'::jsonb) ?| ARRAY[
         'route:attendance','attendance:quick','attendance:manage','attendance:report','attendance:supplemental','attendance:delete'
       ])
     ))
 );
$function$;

CREATE OR REPLACE FUNCTION private.attendance_can_read_class(target_class_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.bes_extra_classes c ON c.id = target_class_id
    WHERE p.id = (SELECT auth.uid()) AND p.approved
      AND (
        private.attendance_is_admin()
        OR (p.role <> 'admin' AND (p.attendance_permissions IS NULL OR cardinality(p.attendance_permissions)=0 OR p.attendance_permissions && ARRAY['attendance:quick','attendance:calendar','attendance:manage','attendance:history','attendance:report']) AND (
          private.attendance_global_permission('attendance:quick')
          OR private.attendance_global_permission('attendance:report')
          OR private.attendance_global_permission('attendance:manage')
          OR c.teacher_id = p.id
          OR (c.teacher_id IS NULL AND lower(nullif(btrim(c.teacher_email), '')) = lower(btrim(p.email)))
          OR EXISTS (
            SELECT 1 FROM public.bes_extra_class_teachers t
            WHERE t.class_id = c.id
              AND (t.teacher_id = p.id
                OR (t.teacher_id IS NULL AND lower(nullif(btrim(t.teacher_email), '')) = lower(btrim(p.email))))
          )
        ))
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.attendance_can_read_details()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT private.attendance_is_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.approved
      AND p.role <> 'admin' AND (p.attendance_permissions IS NULL OR cardinality(p.attendance_permissions)=0 OR p.attendance_permissions &&
      ARRAY['attendance:quick','attendance:manage','attendance:history','attendance:report'])
  );
$function$;
