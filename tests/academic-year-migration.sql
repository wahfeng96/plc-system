-- Run after the migration in a rollback-only transaction; all rows are synthetic.
DO $$
DECLARE old_class uuid; new_class uuid; sid uuid; tid uuid; rid uuid; old_enrollment uuid; new_enrollment uuid;
BEGIN
  INSERT INTO class_types(name,subject,exam_system,form_level,academic_year) VALUES('__year_test__','Math','SPM','Form 4',2026) RETURNING id INTO old_class;
  INSERT INTO class_types(name,subject,exam_system,form_level,academic_year) VALUES('__year_test__','Math','SPM','Form 4',2027) RETURNING id INTO new_class;
  INSERT INTO students(name) VALUES('__year_test__') RETURNING id INTO sid;
  INSERT INTO teachers(name) VALUES('__year_test__') RETURNING id INTO tid;
  SELECT id INTO rid FROM rooms LIMIT 1;
  INSERT INTO schedules(teacher_id,room_id,subject,exam_system,academic_year,day_of_week,start_time,end_time,effective_from) VALUES(tid,rid,'__year_test__','SPM',2026,1,'10:00','12:00','2026-01-01'),(tid,rid,'__year_test__','SPM',2027,1,'10:00','12:00','2027-01-01');
  INSERT INTO student_subjects(student_id,teacher_id,subject,exam_system,academic_year) VALUES(sid,tid,'__year_test__','SPM',2026) RETURNING id INTO old_enrollment;
  INSERT INTO student_subjects(student_id,teacher_id,subject,exam_system,academic_year) VALUES(sid,tid,'__year_test__','SPM',2027) RETURNING id INTO new_enrollment;
  UPDATE class_types SET name='__year_test_renamed__' WHERE id=new_class;
  IF NOT EXISTS(SELECT 1 FROM student_subjects WHERE id=old_enrollment AND subject='__year_test__') OR NOT EXISTS(SELECT 1 FROM student_subjects WHERE id=new_enrollment AND subject='__year_test_renamed__') THEN RAISE EXCEPTION 'Enrollment rename crossed years or failed'; END IF;
  IF (SELECT count(*) FROM schedules WHERE teacher_id=tid AND academic_year=2026 AND subject='__year_test__')<>1 OR (SELECT count(*) FROM schedules WHERE teacher_id=tid AND academic_year=2027 AND subject='__year_test_renamed__')<>1 THEN RAISE EXCEPTION 'Schedule rename crossed years or failed'; END IF;
  BEGIN
    INSERT INTO student_subjects(student_id,teacher_id,subject,exam_system,academic_year) VALUES(sid,tid,'__year_test_renamed__','SPM',2026);
    RAISE EXCEPTION 'Cross-year enrollment was accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    UPDATE class_types SET academic_year=2028 WHERE id=old_class;
    RAISE EXCEPTION 'Year change was accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Create a new class for the new academic year' THEN RAISE; END IF; END;
  IF has_function_privilege('anon','public.save_student_academic_year(uuid,integer,jsonb,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous RPC privilege'; END IF;
END;
$$;
