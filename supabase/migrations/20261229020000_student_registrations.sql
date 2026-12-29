BEGIN;
-- Student IDs remain stable; each year has its own explicit registration.
CREATE TABLE public.student_registrations (
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year integer NOT NULL CHECK (academic_year BETWEEN 2000 AND 2100),
  form_level text NOT NULL,
  registered_by text NOT NULL CHECK (registered_by IN ('admin','teacher')),
  registration_date date NOT NULL CHECK (EXTRACT(YEAR FROM registration_date)=academic_year),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  PRIMARY KEY(student_id,academic_year)
);
ALTER TABLE public.student_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_registrations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.student_registrations TO authenticated;
CREATE POLICY student_registration_read ON public.student_registrations FOR SELECT TO authenticated USING (true);
CREATE POLICY student_registration_admin ON public.student_registrations FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='admin'));
-- Preserve original registrations, including students without classes. Only actual existing
-- enrolments can establish another historical year; never manufacture next-year rows.
INSERT INTO public.student_registrations
SELECT id,extract(year FROM registration_date)::int,form_level,registered_by,registration_date,status FROM public.students;
INSERT INTO public.student_registrations
SELECT s.id,ss.academic_year,s.form_level,s.registered_by,
  greatest(make_date(ss.academic_year,1,1),least(min(ss.commission_start),make_date(ss.academic_year,12,31))),s.status
FROM public.student_subjects ss JOIN public.students s ON s.id=ss.student_id
GROUP BY s.id,ss.academic_year
ON CONFLICT DO NOTHING;
CREATE INDEX student_registrations_year_idx ON public.student_registrations(academic_year,student_id);
ALTER TABLE public.student_subjects ADD CONSTRAINT student_subjects_registration_fk
  FOREIGN KEY (student_id,academic_year) REFERENCES public.student_registrations(student_id,academic_year) ON DELETE CASCADE;
CREATE OR REPLACE FUNCTION public.save_student_academic_year(p_student_id uuid, p_year integer, p_student jsonb, p_subjects jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE sid uuid; item jsonb; enrollment_id uuid; kept uuid[] := ARRAY[]::uuid[]; start_on date;
BEGIN
  IF (auth.jwt()->'user_metadata'->>'role') IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Admin required'; END IF;
  IF p_year IS NULL OR p_year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Invalid academic year'; END IF;
  start_on := GREATEST(make_date(p_year,1,1), LEAST((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date, make_date(p_year,12,31)));
  IF p_student_id IS NULL THEN
    INSERT INTO public.students(name,phone,parent_name,parent_phone,form_level,registered_by,registration_date)
    VALUES (p_student->>'name',p_student->>'phone',p_student->>'parent_name',p_student->>'parent_phone',p_student->>'form_level',p_student->>'registered_by',start_on) RETURNING id INTO sid;
  ELSE
    UPDATE public.students SET name=p_student->>'name',phone=p_student->>'phone',parent_name=p_student->>'parent_name',parent_phone=p_student->>'parent_phone'
      WHERE id=p_student_id RETURNING id INTO sid;
  END IF;
  IF sid IS NULL THEN RAISE EXCEPTION 'Student not found or access denied'; END IF;
  INSERT INTO public.student_registrations(student_id,academic_year,form_level,registered_by,registration_date)
    VALUES(sid,p_year,p_student->>'form_level',p_student->>'registered_by',start_on)
    ON CONFLICT(student_id,academic_year) DO UPDATE SET form_level=EXCLUDED.form_level,registered_by=EXCLUDED.registered_by;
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
