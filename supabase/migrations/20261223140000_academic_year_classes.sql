BEGIN;
-- All existing class definitions and timetables belong to 2026.
ALTER TABLE public.class_types ADD COLUMN academic_year integer NOT NULL DEFAULT 2026;
ALTER TABLE public.schedules ADD COLUMN academic_year integer NOT NULL DEFAULT 2026;
ALTER TABLE public.class_types ALTER COLUMN academic_year SET DEFAULT extract(year from now() AT TIME ZONE 'Asia/Kuala_Lumpur')::integer;
ALTER TABLE public.schedules ALTER COLUMN academic_year SET DEFAULT extract(year from now() AT TIME ZONE 'Asia/Kuala_Lumpur')::integer;
ALTER TABLE public.class_types ADD CONSTRAINT class_types_year_check CHECK (academic_year BETWEEN 2000 AND 2100);
ALTER TABLE public.schedules ADD CONSTRAINT schedules_year_check CHECK (academic_year BETWEEN 2000 AND 2100);
ALTER TABLE public.class_types DROP CONSTRAINT class_types_name_key;
ALTER TABLE public.class_types ADD CONSTRAINT class_types_name_year_key UNIQUE (name, academic_year);
ALTER TABLE public.class_types ADD CONSTRAINT class_types_enrollment_key UNIQUE (name, exam_system, academic_year);
-- Class administration follows the existing admin authorization convention.
DROP POLICY ct_all ON public.class_types;
CREATE POLICY class_types_read ON public.class_types FOR SELECT TO authenticated USING (true);
CREATE POLICY class_types_admin ON public.class_types FOR ALL TO authenticated
  USING ((auth.jwt()->'user_metadata'->>'role') = 'admin')
  WITH CHECK ((auth.jwt()->'user_metadata'->>'role') = 'admin');
-- No enrollment IDs, fees, statuses or historical records are rewritten.
ALTER TABLE public.student_subjects ADD CONSTRAINT student_subjects_year_class_fk
  FOREIGN KEY (subject, exam_system, academic_year)
  REFERENCES public.class_types(name, exam_system, academic_year)
  ON UPDATE CASCADE ON DELETE RESTRICT;
-- Existing cancelled legacy schedules have no corresponding class definition; preserve them.
CREATE FUNCTION public.check_schedule_class_year() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'active' AND NOT EXISTS (SELECT 1 FROM public.class_types c WHERE c.name=NEW.subject AND c.exam_system=NEW.exam_system AND c.academic_year=NEW.academic_year) THEN
    RAISE EXCEPTION 'Select a class in the schedule academic year';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_schedule_class_year() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER schedules_check_class_year BEFORE INSERT OR UPDATE OF subject,exam_system,academic_year,status ON public.schedules FOR EACH ROW EXECUTE FUNCTION public.check_schedule_class_year();
CREATE FUNCTION public.prevent_used_class_deletion() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.schedules s WHERE s.subject=OLD.name AND s.exam_system=OLD.exam_system AND s.academic_year=OLD.academic_year) THEN
    RAISE EXCEPTION 'Class has historical or current schedules';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.prevent_used_class_deletion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER class_types_prevent_used_deletion BEFORE DELETE ON public.class_types FOR EACH ROW EXECUTE FUNCTION public.prevent_used_class_deletion();
CREATE INDEX student_subjects_academic_year_idx ON public.student_subjects(academic_year);
CREATE INDEX schedules_academic_year_idx ON public.schedules(academic_year);
-- Prevent silently moving an existing definition or schedule into another year.
CREATE FUNCTION public.prevent_class_year_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.academic_year <> OLD.academic_year THEN RAISE EXCEPTION 'Create a new class for the new academic year'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.prevent_class_year_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER class_types_year_immutable BEFORE UPDATE OF academic_year ON public.class_types FOR EACH ROW EXECUTE FUNCTION public.prevent_class_year_change();
CREATE TRIGGER schedules_year_immutable BEFORE UPDATE OF academic_year ON public.schedules FOR EACH ROW EXECUTE FUNCTION public.prevent_class_year_change();
-- Schedule names follow the corresponding definition in the same year only.
CREATE FUNCTION public.rename_class_schedules() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.schedules SET subject=NEW.name, exam_system=NEW.exam_system
    WHERE subject=OLD.name AND exam_system=OLD.exam_system AND academic_year=OLD.academic_year;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.rename_class_schedules() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER class_types_rename_schedules AFTER UPDATE OF name, exam_system ON public.class_types FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name OR OLD.exam_system IS DISTINCT FROM NEW.exam_system) EXECUTE FUNCTION public.rename_class_schedules();
-- Atomic, RLS-respecting student/enrollment editor. Does not touch other years.
CREATE FUNCTION public.save_student_academic_year(p_student_id uuid, p_year integer, p_student jsonb, p_subjects jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE sid uuid; item jsonb; enrollment_id uuid; kept uuid[] := ARRAY[]::uuid[]; start_on date;
BEGIN
  IF (auth.jwt()->'user_metadata'->>'role') IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Admin required'; END IF;
  IF p_year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Invalid academic year'; END IF;
  start_on := GREATEST(make_date(p_year,1,1), LEAST((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date, make_date(p_year,12,31)));
  IF p_student_id IS NULL THEN
    INSERT INTO public.students(name,phone,parent_name,parent_phone,form_level,registered_by)
    VALUES (p_student->>'name',p_student->>'phone',p_student->>'parent_name',p_student->>'parent_phone',p_student->>'form_level',p_student->>'registered_by') RETURNING id INTO sid;
  ELSE
    UPDATE public.students SET name=p_student->>'name',phone=p_student->>'phone',parent_name=p_student->>'parent_name',parent_phone=p_student->>'parent_phone',form_level=p_student->>'form_level',registered_by=p_student->>'registered_by'
      WHERE id=p_student_id RETURNING id INTO sid;
  END IF;
  IF sid IS NULL THEN RAISE EXCEPTION 'Student not found or access denied'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_subjects) j GROUP BY j->>'teacher_id',j->>'subject',j->>'exam_system' HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate class enrollment';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_subjects) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.class_types c WHERE c.name=item->>'subject' AND c.exam_system=item->>'exam_system' AND c.academic_year=p_year AND c.status='active') THEN
      RAISE EXCEPTION 'Select an active class in the chosen year';
    END IF;
    enrollment_id := NULLIF(item->>'id','')::uuid;
    IF enrollment_id IS NOT NULL THEN
      -- If the class or teacher changes, retain the original enrollment as dropped.
      UPDATE public.student_subjects SET tuition_fee=(item->>'tuition_fee')::numeric, registered_by_admin=(item->>'registered_by_admin')::boolean
        WHERE id=enrollment_id AND student_id=sid AND academic_year=p_year AND status='active'
          AND teacher_id=(item->>'teacher_id')::uuid AND subject=item->>'subject' AND exam_system=item->>'exam_system'
        RETURNING id INTO enrollment_id;
    END IF;
    IF enrollment_id IS NULL THEN
      INSERT INTO public.student_subjects(student_id,teacher_id,subject,exam_system,academic_year,tuition_fee,registered_by_admin,commission_start)
      VALUES(sid,(item->>'teacher_id')::uuid,item->>'subject',item->>'exam_system',p_year,(item->>'tuition_fee')::numeric,(item->>'registered_by_admin')::boolean,start_on)
      RETURNING id INTO enrollment_id;
    END IF;
    kept := array_append(kept,enrollment_id);
  END LOOP;
  UPDATE public.student_subjects SET status='dropped',commission_end=COALESCE(commission_end,start_on)
    WHERE student_id=sid AND academic_year=p_year AND status='active' AND NOT(id=ANY(kept));
  RETURN sid;
END;
$$;
REVOKE ALL ON FUNCTION public.save_student_academic_year(uuid,integer,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_student_academic_year(uuid,integer,jsonb,jsonb) TO authenticated;
COMMIT;
