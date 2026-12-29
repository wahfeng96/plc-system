-- Run only after applying the migration, inside a disposable or rollback-only database.
DO $$
DECLARE aid uuid := gen_random_uuid(); sid uuid; new_sid uuid; payload jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',aid,'user_metadata',jsonb_build_object('role','admin'))::text,true);
  payload := '{"name":"__registration_fixture__","parent_name":"","parent_phone":"","form_level":"Form 4","registered_by":"admin"}'::jsonb;
  sid := public.save_student_academic_year(NULL,2026,payload,'[]');
  IF EXISTS(SELECT 1 FROM public.student_registrations WHERE student_id=sid AND academic_year=2027) THEN RAISE EXCEPTION 'Unexpected carryover'; END IF;
  new_sid := public.save_student_academic_year(sid,2027,payload || '{"form_level":"Form 5"}','[]');
  IF new_sid<>sid OR (SELECT count(*) FROM public.student_registrations WHERE student_id=sid)<>2 THEN RAISE EXCEPTION 'Returning student did not retain identity'; END IF;
  UPDATE public.student_registrations SET status='inactive' WHERE student_id=sid AND academic_year=2027;
  IF NOT EXISTS(SELECT 1 FROM public.student_registrations WHERE student_id=sid AND academic_year=2026 AND status='active' AND form_level='Form 4') THEN RAISE EXCEPTION '2027 registration changed 2026 history'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.student_registrations WHERE student_id=sid AND academic_year=2027 AND status='inactive' AND form_level='Form 5') THEN RAISE EXCEPTION '2027 metadata is incorrect'; END IF;
  IF has_function_privilege('anon','public.save_student_academic_year(uuid,integer,jsonb,jsonb)','EXECUTE') OR has_table_privilege('anon','public.student_registrations','SELECT') THEN RAISE EXCEPTION 'Anonymous registration access'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',aid,'user_metadata',jsonb_build_object('role','teacher'))::text,true);
  BEGIN
    PERFORM public.save_student_academic_year(sid,2028,payload,'[]');
    RAISE EXCEPTION 'Teacher registration write allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admin required' THEN RAISE; END IF; END;
END;
$$;
