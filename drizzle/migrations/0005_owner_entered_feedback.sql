ALTER TABLE public.cascade_responses ADD COLUMN submitted_by uuid;
COMMENT ON COLUMN public.cascade_responses.submitted_by IS 'Owner who entered this feedback on behalf of the recipient; null for self-submitted or legacy feedback.';
ALTER POLICY "responses insert own" ON public.cascade_responses WITH CHECK (
  submitted_by IS NULL
  AND member_id IN (SELECT public.my_member_ids())
  AND EXISTS (SELECT 1 FROM public.cascade_recipients r WHERE r.cascade_id = cascade_responses.cascade_id AND r.member_id = cascade_responses.member_id AND r.org_id = cascade_responses.org_id)
);
CREATE OR REPLACE FUNCTION public.submit_feedback_on_behalf(_response_id uuid, _cascade_id uuid, _member_id uuid, _feedback text, _questions text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cascades%ROWTYPE; existing public.cascade_responses%ROWTYPE; inserted_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO c FROM public.cascades WHERE id = _cascade_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cascade not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_members WHERE org_id = c.org_id AND user_id = auth.uid() AND role = 'owner') THEN
    RAISE EXCEPTION 'Only the organization owner can enter feedback on behalf of another person';
  END IF;
  IF c.status NOT IN ('sent', 'closed') THEN RAISE EXCEPTION 'Send the cascade before recording feedback'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cascade_recipients r JOIN public.org_members m ON m.id = r.member_id WHERE r.cascade_id = c.id AND r.org_id = c.org_id AND r.member_id = _member_id AND m.org_id = c.org_id) THEN
    RAISE EXCEPTION 'Choose a recipient of this cascade';
  END IF;
  IF length(btrim(coalesce(_feedback, ''))) = 0 OR length(_feedback) > 20000 THEN RAISE EXCEPTION 'Feedback must contain 1 to 20000 characters'; END IF;
  IF length(coalesce(_questions, '')) > 10000 THEN RAISE EXCEPTION 'Questions must contain at most 10000 characters'; END IF;
  INSERT INTO public.cascade_responses (id, cascade_id, org_id, member_id, feedback, questions, submitted_by)
  VALUES (_response_id, c.id, c.org_id, _member_id, btrim(_feedback), nullif(btrim(_questions), ''), auth.uid())
  ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted_id;
  IF inserted_id IS NULL THEN
    SELECT * INTO existing FROM public.cascade_responses WHERE id = _response_id;
    IF existing.cascade_id IS DISTINCT FROM c.id OR existing.member_id IS DISTINCT FROM _member_id OR existing.org_id IS DISTINCT FROM c.org_id OR existing.submitted_by IS DISTINCT FROM auth.uid() OR existing.feedback IS DISTINCT FROM btrim(_feedback) OR existing.questions IS DISTINCT FROM nullif(btrim(_questions), '') THEN
      RAISE EXCEPTION 'Submission ID already used for different feedback';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO public.audit_log (org_id, actor_id, action, entity_id)
  VALUES (c.org_id, auth.uid(), 'feedback_submitted_on_behalf: ' || jsonb_build_object('cascade_id', c.id, 'member_id', _member_id)::text, inserted_id);
  RETURN inserted_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.submit_feedback_on_behalf(uuid, uuid, uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_feedback_on_behalf(uuid, uuid, uuid, text, text) TO authenticated;
