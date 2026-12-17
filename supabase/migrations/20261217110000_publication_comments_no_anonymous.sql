-- Commentaires des publications : vrais comptes seulement (ADR 0013).
-- Les enquêteurs ont une session anonyme Supabase (rôle authenticated, is_anonymous) :
-- ils ne lisent ni n'écrivent les commentaires, comme un visiteur sans compte.

drop policy publication_comments_select on public.publication_comments;
create policy publication_comments_select on public.publication_comments for select to authenticated
  using (
    (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) is false
    and public.can_read_publication(publication_id)
  );

drop policy publication_comments_insert on public.publication_comments;
create policy publication_comments_insert on public.publication_comments for insert to authenticated
  with check (
    (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) is false
    and author_id = (select auth.uid())
    and public.can_read_publication(publication_id)
    and (parent_id is null or public.can_reply_publication_comment(parent_id))
  );
