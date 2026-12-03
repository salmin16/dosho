-- ============================================================================
-- MineConnect: Bidirectional EN <-> SW Knowledge Translations Cleanup & Backfill
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Safe, idempotent migration that:
-- 1. Removes any deprecated Spanish ('es') keys from `knowledge_articles.translations`
--    and `attachments[].labels` so only English ('en') and Kiswahili ('sw') remain.
-- 2. Detects Swahili-authored rows (e.g. "Tanzania Yaendelea Kuvutia Uwekezaji...")
--    stored in top-level columns without `translations.sw`, copies their Swahili
--    prose into `translations.sw`, and strips any accidental Swahili copy from
--    `translations.en` so they are cleanly translated to English on read / Admin sync.
-- 3. Backfills `translations.en` for English-authored rows whose `translations.en`
--    entry is currently missing, preserving all existing `translations.sw` content.
-- ============================================================================

DO $$
DECLARE
  rec RECORD;
  cleaned_tr JSONB;
  cleaned_atts JSONB;
  is_sw_title BOOLEAN;
  en_tr JSONB;
  sw_tr JSONB;
  en_tr_title TEXT;
  en_tr_is_sw BOOLEAN;
  sw_payload JSONB;
  en_payload JSONB;
BEGIN
  IF to_regclass('public.knowledge_articles') IS NULL THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT
      id,
      slug,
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
    -- 1. Strip deprecated 'es' locale from translations JSONB
    cleaned_tr := CASE
      WHEN jsonb_typeof(rec.translations) = 'object' THEN rec.translations - 'es'
      ELSE '{}'::jsonb
    END;

    -- 2. Strip deprecated 'es' keys from attachment labels JSONB
    IF jsonb_typeof(rec.attachments) = 'array' THEN
      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN jsonb_typeof(elem -> 'labels') = 'object' THEN
              jsonb_set(elem, '{labels}', (elem -> 'labels') - 'es', true)
            ELSE elem
          END
        ),
        '[]'::jsonb
      )
      INTO cleaned_atts
      FROM jsonb_array_elements(rec.attachments) AS elem;
    ELSE
      cleaned_atts := '[]'::jsonb;
    END IF;

    -- 3. Detect whether the top-level title/content is authored in Kiswahili
    --    (strip protected proper nouns "Tume ya Madini" / "Masoko ya Madini" before matching)
    is_sw_title := (
      regexp_replace(
        lower(COALESCE(rec.title, '')),
        '(tume ya madini|masoko ya madini)',
        '',
        'gi'
      ) ~ '\m(yaendelea|kuvutia|uwekezaji|katika|mkakati|muhimu|mwongozo|taarifa|uchimbaji|wachimbaji|leseni|sheria|mrabaha|maombi|serikali|nyaraka|uzingatiaji|biashara|elimu|habari|matangazo|usajili|uhuishaji|uhakiki|vibali|madini)\M'
    );

    en_tr := CASE
      WHEN jsonb_typeof(cleaned_tr -> 'en') = 'object' THEN cleaned_tr -> 'en'
      ELSE '{}'::jsonb
    END;
    sw_tr := CASE
      WHEN jsonb_typeof(cleaned_tr -> 'sw') = 'object' THEN cleaned_tr -> 'sw'
      ELSE '{}'::jsonb
    END;

    en_tr_title := COALESCE(en_tr ->> 'title', '');
    en_tr_is_sw := (
      en_tr_title <> '' AND
      regexp_replace(
        lower(en_tr_title),
        '(tume ya madini|masoko ya madini)',
        '',
        'gi'
      ) ~ '\m(yaendelea|kuvutia|uwekezaji|katika|mkakati|muhimu|mwongozo|taarifa|uchimbaji|wachimbaji|leseni|sheria|mrabaha|maombi|serikali|nyaraka|uzingatiaji|biashara|elimu|habari|matangazo|usajili|uhuishaji|uhakiki|vibali|madini)\M'
    );

    IF is_sw_title THEN
      -- Preserve original Swahili content under translations.sw if missing
      IF COALESCE(sw_tr ->> 'title', '') = '' OR COALESCE(sw_tr ->> 'body_content', '') = '' THEN
        sw_payload := jsonb_strip_nulls(
          jsonb_build_object(
            'title', NULLIF(btrim(rec.title), ''),
            'subtopic_tag', NULLIF(btrim(rec.subtopic_tag), ''),
            'summary', NULLIF(btrim(rec.summary), ''),
            'body_content', NULLIF(btrim(rec.body_content), ''),
            'source_authority', NULLIF(btrim(rec.source_authority), ''),
            'checklist', CASE WHEN array_length(rec.checklist, 1) > 0 THEN to_jsonb(rec.checklist) ELSE NULL END
          )
        );
        cleaned_tr := jsonb_set(cleaned_tr, '{sw}', sw_payload || sw_tr, true);
      END IF;

      -- Remove Swahili text accidentally copied into translations.en
      IF en_tr_is_sw OR (en_tr_title <> '' AND lower(btrim(en_tr_title)) = lower(btrim(rec.title))) THEN
        cleaned_tr := cleaned_tr - 'en';
      END IF;
    ELSE
      -- English-authored row: ensure translations.en is populated from top-level English fields
      IF COALESCE(en_tr ->> 'title', '') = '' OR COALESCE(en_tr ->> 'body_content', '') = '' THEN
        en_payload := jsonb_strip_nulls(
          jsonb_build_object(
            'title', NULLIF(btrim(rec.title), ''),
            'subtopic_tag', NULLIF(btrim(rec.subtopic_tag), ''),
            'summary', NULLIF(btrim(rec.summary), ''),
            'body_content', NULLIF(btrim(rec.body_content), ''),
            'source_authority', NULLIF(btrim(rec.source_authority), ''),
            'checklist', CASE WHEN array_length(rec.checklist, 1) > 0 THEN to_jsonb(rec.checklist) ELSE NULL END
          )
        );
        cleaned_tr := jsonb_set(cleaned_tr, '{en}', en_payload || en_tr, true);
      END IF;
    END IF;

    IF cleaned_tr IS DISTINCT FROM rec.translations OR cleaned_atts IS DISTINCT FROM rec.attachments THEN
      UPDATE public.knowledge_articles
      SET
        translations = cleaned_tr,
        attachments = cleaned_atts
      WHERE id = rec.id;
    END IF;
  END LOOP;
END
$$;
