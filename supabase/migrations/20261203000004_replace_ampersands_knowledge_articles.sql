-- ============================================================================
-- MineConnect: Replace Visible Ampersands (&) with "and" / "na" in Knowledge Desk
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Safe, idempotent migration updating existing rows in `public.knowledge_articles`
-- (title, subtopic_tag, summary, body_content, source_authority, checklist,
-- translations.en, translations.sw, attachments[].label, attachments[].labels)
-- while preserving all URLs and query parameters intact.
-- ============================================================================

CREATE OR REPLACE FUNCTION pg_temp.mc_replace_visible_amp(input_text TEXT, conj TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  parts TEXT[];
  out_text TEXT := '';
  idx INT;
  seg TEXT;
  url_re CONSTANT TEXT := '(https?://[^\s\)''"`<>]+)';
BEGIN
  IF input_text IS NULL OR position('&' IN input_text) = 0 THEN
    RETURN input_text;
  END IF;

  -- Split out URLs so query parameters (?a=1&b=2) are never altered
  -- Use simple placeholder loop for any URLs present
  IF input_text ~ 'https?://[^\s]*&' THEN
    -- Preserve URLs by temporarily splitting on whitespace boundaries
    parts := regexp_split_to_array(input_text, '(\s+)');
    FOR idx IN 1..COALESCE(array_length(parts, 1), 0) LOOP
      seg := parts[idx];
      IF seg ~* 'https?://' THEN
        out_text := out_text || seg;
      ELSE
        seg := regexp_replace(seg, '([A-Za-z0-9\)\]])\s*&amp;\s*([A-Za-z0-9\(\[])', '\1 ' || conj || ' \2', 'g');
        seg := regexp_replace(seg, '([A-Za-z0-9\)\]])\s*&\s*([A-Za-z0-9\(\[])', '\1 ' || conj || ' \2', 'g');
        IF seg = '&' OR seg = '&amp;' THEN
          seg := conj;
        END IF;
        out_text := out_text || seg;
      END IF;
    END LOOP;
    RETURN out_text;
  END IF;

  seg := input_text;
  seg := regexp_replace(seg, '([A-Za-z0-9\)\]])\s*&amp;\s*([A-Za-z0-9\(\[])', '\1 ' || conj || ' \2', 'g');
  seg := regexp_replace(seg, '([A-Za-z0-9\)\]])\s*&\s*([A-Za-z0-9\(\[])', '\1 ' || conj || ' \2', 'g');
  seg := regexp_replace(seg, '([A-Za-z0-9\)\]])\s*&\s*([A-Za-z0-9\(\[])', '\1 ' || conj || ' \2', 'g');
  RETURN seg;
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.mc_clean_locale_jsonb(tr JSONB, conj TEXT)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  out_tr JSONB;
  k TEXT;
  clean_list JSONB;
BEGIN
  IF tr IS NULL OR jsonb_typeof(tr) <> 'object' THEN
    RETURN tr;
  END IF;
  out_tr := tr;

  FOREACH k IN ARRAY ARRAY['title', 'subtopic_tag', 'summary', 'body_content', 'source_authority'] LOOP
    IF jsonb_typeof(out_tr -> k) = 'string' THEN
      out_tr := jsonb_set(
        out_tr,
        ARRAY[k],
        to_jsonb(pg_temp.mc_replace_visible_amp(out_tr ->> k, conj)),
        true
      );
    END IF;
  END LOOP;

  IF jsonb_typeof(out_tr -> 'checklist') = 'array' THEN
    SELECT COALESCE(
      jsonb_agg(to_jsonb(pg_temp.mc_replace_visible_amp(elem, conj))),
      '[]'::jsonb
    )
    INTO clean_list
    FROM jsonb_array_elements_text(out_tr -> 'checklist') AS elem;
    out_tr := jsonb_set(out_tr, '{checklist}', clean_list, true);
  END IF;

  RETURN out_tr;
END;
$$;

DO $$
DECLARE
  rec RECORD;
  next_title TEXT;
  next_subtopic TEXT;
  next_summary TEXT;
  next_body TEXT;
  next_authority TEXT;
  next_checklist TEXT[];
  next_translations JSONB;
  next_attachments JSONB;
  top_conj TEXT;
BEGIN
  IF to_regclass('public.knowledge_articles') IS NULL THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT
      id,
      title,
      COALESCE(subtopic_tag, '') AS subtopic_tag,
      COALESCE(summary, '') AS summary,
      COALESCE(body_content, '') AS body_content,
      COALESCE(source_authority, '') AS source_authority,
      COALESCE(checklist, ARRAY[]::text[]) AS checklist,
      COALESCE(translations, '{}'::jsonb) AS translations,
      COALESCE(attachments, '[]'::jsonb) AS attachments
    FROM public.knowledge_articles
  LOOP
    top_conj := CASE
      WHEN regexp_replace(lower(COALESCE(rec.title, '')), '(tume ya madini|masoko ya madini)', '', 'gi')
           ~ '\m(yaendelea|kuvutia|uwekezaji|katika|mkakati|muhimu|mwongozo|taarifa|uchimbaji|leseni|sheria|mrabaha|madini)\M'
      THEN 'na'
      ELSE 'and'
    END;

    next_title := pg_temp.mc_replace_visible_amp(rec.title, top_conj);
    next_subtopic := pg_temp.mc_replace_visible_amp(rec.subtopic_tag, top_conj);
    next_summary := pg_temp.mc_replace_visible_amp(rec.summary, top_conj);
    next_body := pg_temp.mc_replace_visible_amp(rec.body_content, top_conj);
    next_authority := pg_temp.mc_replace_visible_amp(rec.source_authority, top_conj);

    SELECT COALESCE(
      array_agg(pg_temp.mc_replace_visible_amp(item, top_conj)),
      ARRAY[]::text[]
    )
    INTO next_checklist
    FROM unnest(rec.checklist) AS item;

    next_translations := CASE
      WHEN jsonb_typeof(rec.translations) = 'object' THEN rec.translations
      ELSE '{}'::jsonb
    END;

    IF jsonb_typeof(next_translations -> 'en') = 'object' THEN
      next_translations := jsonb_set(
        next_translations,
        '{en}',
        pg_temp.mc_clean_locale_jsonb(next_translations -> 'en', 'and'),
        true
      );
    END IF;

    IF jsonb_typeof(next_translations -> 'sw') = 'object' THEN
      next_translations := jsonb_set(
        next_translations,
        '{sw}',
        pg_temp.mc_clean_locale_jsonb(next_translations -> 'sw', 'na'),
        true
      );
    END IF;

    IF jsonb_typeof(rec.attachments) = 'array' THEN
      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN jsonb_typeof(elem) = 'object' THEN
              (
                CASE
                  WHEN jsonb_typeof(elem -> 'label') = 'string' THEN
                    jsonb_set(
                      elem,
                      '{label}',
                      to_jsonb(pg_temp.mc_replace_visible_amp(elem ->> 'label', 'and')),
                      true
                    )
                  ELSE elem
                END
              ) ||
              CASE
                WHEN jsonb_typeof(elem -> 'labels') = 'object' THEN
                  jsonb_build_object(
                    'labels',
                    (elem -> 'labels') ||
                    CASE
                      WHEN jsonb_typeof(elem -> 'labels' -> 'en') = 'string' THEN
                        jsonb_build_object('en', pg_temp.mc_replace_visible_amp(elem -> 'labels' ->> 'en', 'and'))
                      ELSE '{}'::jsonb
                    END ||
                    CASE
                      WHEN jsonb_typeof(elem -> 'labels' -> 'sw') = 'string' THEN
                        jsonb_build_object('sw', pg_temp.mc_replace_visible_amp(elem -> 'labels' ->> 'sw', 'na'))
                      ELSE '{}'::jsonb
                    END
                  )
                ELSE '{}'::jsonb
              END
            ELSE elem
          END
        ),
        '[]'::jsonb
      )
      INTO next_attachments
      FROM jsonb_array_elements(rec.attachments) AS elem;
    ELSE
      next_attachments := '[]'::jsonb;
    END IF;

    IF next_title IS DISTINCT FROM rec.title
       OR next_subtopic IS DISTINCT FROM rec.subtopic_tag
       OR next_summary IS DISTINCT FROM rec.summary
       OR next_body IS DISTINCT FROM rec.body_content
       OR next_authority IS DISTINCT FROM rec.source_authority
       OR next_checklist IS DISTINCT FROM rec.checklist
       OR next_translations IS DISTINCT FROM rec.translations
       OR next_attachments IS DISTINCT FROM rec.attachments
    THEN
      UPDATE public.knowledge_articles
      SET
        title = next_title,
        subtopic_tag = next_subtopic,
        summary = next_summary,
        body_content = next_body,
        source_authority = next_authority,
        checklist = next_checklist,
        translations = next_translations,
        attachments = next_attachments
      WHERE id = rec.id;
    END IF;
  END LOOP;
END
$$;
