-- Draft for an empty, isolated Staging notes table only.
-- Derived from workout_day_notes_schema.sql, with referenced-day ownership checked
-- in every policy. Never run on an existing notes table or the working database.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.workout_day_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workout_day_id uuid NOT NULL REFERENCES public.workout_days(id) ON DELETE CASCADE,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workout_day_notes_user_idx ON public.workout_day_notes(user_id);
CREATE INDEX workout_day_notes_day_idx ON public.workout_day_notes(workout_day_id);
CREATE UNIQUE INDEX workout_day_notes_day_unique ON public.workout_day_notes(workout_day_id);
ALTER TABLE public.workout_day_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workout_day_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workout_day_notes TO authenticated, service_role;

CREATE POLICY workout_day_notes_select_own ON public.workout_day_notes FOR SELECT TO authenticated
  USING ((SELECT auth.uid())=user_id AND EXISTS (
    SELECT 1 FROM public.workout_days d WHERE d.id=workout_day_notes.workout_day_id AND d.user_id=(SELECT auth.uid())
  ));
CREATE POLICY workout_day_notes_insert_own ON public.workout_day_notes FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid())=user_id AND EXISTS (
    SELECT 1 FROM public.workout_days d WHERE d.id=workout_day_notes.workout_day_id AND d.user_id=(SELECT auth.uid())
  ));
CREATE POLICY workout_day_notes_update_own ON public.workout_day_notes FOR UPDATE TO authenticated
  USING ((SELECT auth.uid())=user_id AND EXISTS (
    SELECT 1 FROM public.workout_days d WHERE d.id=workout_day_notes.workout_day_id AND d.user_id=(SELECT auth.uid())
  ))
  WITH CHECK ((SELECT auth.uid())=user_id AND EXISTS (
    SELECT 1 FROM public.workout_days d WHERE d.id=workout_day_notes.workout_day_id AND d.user_id=(SELECT auth.uid())
  ));
CREATE POLICY workout_day_notes_delete_own ON public.workout_day_notes FOR DELETE TO authenticated
  USING ((SELECT auth.uid())=user_id AND EXISTS (
    SELECT 1 FROM public.workout_days d WHERE d.id=workout_day_notes.workout_day_id AND d.user_id=(SELECT auth.uid())
  ));

CREATE FUNCTION public.update_workout_day_notes_updated_at() RETURNS trigger
  LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  NEW.updated_at=now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER update_workout_day_notes_updated_at
  BEFORE UPDATE ON public.workout_day_notes FOR EACH ROW
  EXECUTE FUNCTION public.update_workout_day_notes_updated_at();
REVOKE EXECUTE ON FUNCTION public.update_workout_day_notes_updated_at() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
