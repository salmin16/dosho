
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_audit_logs: {
        Row: {
          action_type: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          target_id: string | null
          target_summary: string | null
          target_table: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_summary?: string | null
          target_table: string
        }
        Update: {
          action_type?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          target_id?: string | null
          target_summary?: string | null
          target_table?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string
          id: string
          ip_address: string | null
          metadata: NonNullable<Json>
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      compliance_complaints: {
        Row: {
          admin_notes: string | null
          category: string
          closed_at: string | null
          closed_by: string | null
          created_at: string
          description: string
          id: string
          reference_code: string | null
          reporter_email: string
          reporter_id: string | null
          reporter_user_id: string | null
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_reference: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          category: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          description: string
          id?: string
          reference_code?: string | null
          reporter_email: string
          reporter_id?: string | null
          reporter_user_id?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_reference?: string | null
          updated_at?: string | null
        }
        Update: {
          admin_notes?: string | null
          category?: string
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          description?: string
          id?: string
          reference_code?: string | null
          reporter_email?: string
          reporter_id?: string | null
          reporter_user_id?: string | null
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_reference?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      counterparty_alert_events: {
        Row: {
          counterparty_id: string
          counterparty_name: string | null
          created_at: string
          email_dispatched: boolean
          follower_id: string
          id: string
          is_read: boolean
          listing_id: string
          listing_title: string
          listing_type: string
        }
        ComputedFields: never
        Insert: {
          counterparty_id: string
          counterparty_name?: string | null
          created_at?: string
          email_dispatched?: boolean
          follower_id: string
          id?: string
          is_read?: boolean
          listing_id: string
          listing_title: string
          listing_type: string
        }
        Update: {
          counterparty_id?: string
          counterparty_name?: string | null
          created_at?: string
          email_dispatched?: boolean
          follower_id?: string
          id?: string
          is_read?: boolean
          listing_id?: string
          listing_title?: string
          listing_type?: string
        }
        Relationships: []
      }
      followed_counterparties: {
        Row: {
          counterparty_id: string
          counterparty_kind: string
          counterparty_name: string
          counterparty_role: string | null
          created_at: string
          follower_id: string
          id: string
          instant_alerts_enabled: boolean
          private_note: string | null
        }
        ComputedFields: never
        Insert: {
          counterparty_id: string
          counterparty_kind?: string
          counterparty_name: string
          counterparty_role?: string | null
          created_at?: string
          follower_id: string
          id?: string
          instant_alerts_enabled?: boolean
          private_note?: string | null
        }
        Update: {
          counterparty_id?: string
          counterparty_kind?: string
          counterparty_name?: string
          counterparty_role?: string | null
          created_at?: string
          follower_id?: string
          id?: string
          instant_alerts_enabled?: boolean
          private_note?: string | null
        }
        Relationships: []
      }
      jv_data_room_items: {
        Row: {
          category: string
          created_at: string
          file_name: string
          file_size_bytes: number | null
          id: string
          mime_type: string | null
          opportunity_id: string
          owner_id: string
          storage_bucket: string
          storage_path: string
          summary: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          file_name: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          opportunity_id: string
          owner_id: string
          storage_bucket?: string
          storage_path: string
          summary?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          file_name?: string
          file_size_bytes?: number | null
          id?: string
          mime_type?: string | null
          opportunity_id?: string
          owner_id?: string
          storage_bucket?: string
          storage_path?: string
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "jv_data_room_items_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      jv_data_room_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          id: string
          nda_acknowledged: boolean
          opportunity_id: string
          opportunity_title: string
          owner_decision_note: string | null
          owner_id: string
          purpose: string
          requester_email: string | null
          requester_id: string
          requester_name: string
          requester_organization: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          id?: string
          nda_acknowledged?: boolean
          opportunity_id: string
          opportunity_title: string
          owner_decision_note?: string | null
          owner_id: string
          purpose: string
          requester_email?: string | null
          requester_id: string
          requester_name: string
          requester_organization?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          id?: string
          nda_acknowledged?: boolean
          opportunity_id?: string
          opportunity_title?: string
          owner_decision_note?: string | null
          owner_id?: string
          purpose?: string
          requester_email?: string | null
          requester_id?: string
          requester_name?: string
          requester_organization?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "jv_data_room_requests_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_articles: {
        Row: {
          attachments: NonNullable<Json>
          body_content: string
          checklist: string[]
          content_sections: NonNullable<Json>
          cover_image_url: string | null
          created_at: string
          id: string
          pillar: string
          published_at: string | null
          read_time_minutes: number
          slug: string
          source_authority: string | null
          status: string
          subtopic_tag: string | null
          summary: string | null
          title: string
          translations: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          body_content?: string
          checklist?: string[]
          content_sections?: NonNullable<Json>
          cover_image_url?: string | null
          created_at?: string
          id?: string
          pillar: string
          published_at?: string | null
          read_time_minutes?: number
          slug: string
          source_authority?: string | null
          status?: string
          subtopic_tag?: string | null
          summary?: string | null
          title: string
          translations?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          attachments?: NonNullable<Json>
          body_content?: string
          checklist?: string[]
          content_sections?: NonNullable<Json>
          cover_image_url?: string | null
          created_at?: string
          id?: string
          pillar?: string
          published_at?: string | null
          read_time_minutes?: number
          slug?: string
          source_authority?: string | null
          status?: string
          subtopic_tag?: string | null
          summary?: string | null
          title?: string
          translations?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      listing_expiry_email_queue: {
        Row: {
          attempts: number
          created_at: string
          deadline_at: string
          edit_url: string
          id: string
          last_error: string | null
          listing_id: string
          listing_title: string
          listing_type: string
          recipient_email: string
          recipient_name: string | null
          reference_code: string | null
          sent_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          deadline_at: string
          edit_url: string
          id?: string
          last_error?: string | null
          listing_id: string
          listing_title: string
          listing_type: string
          recipient_email: string
          recipient_name?: string | null
          reference_code?: string | null
          sent_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          deadline_at?: string
          edit_url?: string
          id?: string
          last_error?: string | null
          listing_id?: string
          listing_title?: string
          listing_type?: string
          recipient_email?: string
          recipient_name?: string | null
          reference_code?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      listing_inquiries: {
        Row: {
          created_at: string
          id: string
          inquiry_type: string
          listing_id: string
          listing_title: string | null
          listing_type: string
          message: string
          owner_id: string | null
          requester_email: string | null
          requester_id: string
          requester_name: string | null
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          inquiry_type?: string
          listing_id: string
          listing_title?: string | null
          listing_type: string
          message: string
          owner_id?: string | null
          requester_email?: string | null
          requester_id: string
          requester_name?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          inquiry_type?: string
          listing_id?: string
          listing_title?: string | null
          listing_type?: string
          message?: string
          owner_id?: string | null
          requester_email?: string | null
          requester_id?: string
          requester_name?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      listing_protected_dossiers: {
        Row: {
          attachments: NonNullable<Json>
          company_registration: string | null
          counterparty_name: string | null
          counterparty_role: string | null
          created_at: string
          direct_email: string | null
          direct_phone: string | null
          id: string
          licence_reference_full: string | null
          listing_id: string
          listing_type: string
          local_content_ref: string | null
          owner_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          company_registration?: string | null
          counterparty_name?: string | null
          counterparty_role?: string | null
          created_at?: string
          direct_email?: string | null
          direct_phone?: string | null
          id?: string
          licence_reference_full?: string | null
          listing_id: string
          listing_type: string
          local_content_ref?: string | null
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          attachments?: NonNullable<Json>
          company_registration?: string | null
          counterparty_name?: string | null
          counterparty_role?: string | null
          created_at?: string
          direct_email?: string | null
          direct_phone?: string | null
          id?: string
          licence_reference_full?: string | null
          listing_id?: string
          listing_type?: string
          local_content_ref?: string | null
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      listing_storage_cleanup_queue: {
        Row: {
          bucket_name: string
          created_at: string
          id: string
          listing_id: string
          listing_type: string
          processed_at: string | null
          status: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          bucket_name?: string
          created_at?: string
          id?: string
          listing_id: string
          listing_type: string
          processed_at?: string | null
          status?: string
          storage_path: string
        }
        Update: {
          bucket_name?: string
          created_at?: string
          id?: string
          listing_id?: string
          listing_type?: string
          processed_at?: string | null
          status?: string
          storage_path?: string
        }
        Relationships: []
      }
      market_sync_logs: {
        Row: {
          commodities_synced: number
          created_at: string
          error_message: string | null
          id: string
          latency_ms: number
          provider: string
          status: string
          sync_mode: string
        }
        ComputedFields: never
        Insert: {
          commodities_synced?: number
          created_at?: string
          error_message?: string | null
          id?: string
          latency_ms?: number
          provider: string
          status: string
          sync_mode: string
        }
        Update: {
          commodities_synced?: number
          created_at?: string
          error_message?: string | null
          id?: string
          latency_ms?: number
          provider?: string
          status?: string
          sync_mode?: string
        }
        Relationships: []
      }
      mineral_prices: {
        Row: {
          buying_centre_price_usd: number
          category: string
          change_24h_usd: number | null
          day_high_usd: number | null
          day_low_usd: number | null
          day_open_usd: number | null
          exchange_desk: string | null
          feed_source: string | null
          id: string
          inspection_fee_pct: number
          last_synced_at: string | null
          local_market_price_usd: number
          local_statutory_unit: string
          mineral_name: string
          producing_regions: string
          purity_note: string
          royalty_rate_pct: number
          sparkline_points: NonNullable<Json>
          symbol: string
          trend_percentage: number
          unit: string
          updated_at: string
          world_market_price_usd: number
        }
        ComputedFields: never
        Insert: {
          buying_centre_price_usd: number
          category?: string
          change_24h_usd?: number | null
          day_high_usd?: number | null
          day_low_usd?: number | null
          day_open_usd?: number | null
          exchange_desk?: string | null
          feed_source?: string | null
          id?: string
          inspection_fee_pct?: number
          last_synced_at?: string | null
          local_market_price_usd: number
          local_statutory_unit?: string
          mineral_name: string
          producing_regions?: string
          purity_note?: string
          royalty_rate_pct?: number
          sparkline_points?: NonNullable<Json>
          symbol: string
          trend_percentage?: number
          unit?: string
          updated_at?: string
          world_market_price_usd: number
        }
        Update: {
          buying_centre_price_usd?: number
          category?: string
          change_24h_usd?: number | null
          day_high_usd?: number | null
          day_low_usd?: number | null
          day_open_usd?: number | null
          exchange_desk?: string | null
          feed_source?: string | null
          id?: string
          inspection_fee_pct?: number
          last_synced_at?: string | null
          local_market_price_usd?: number
          local_statutory_unit?: string
          mineral_name?: string
          producing_regions?: string
          purity_note?: string
          royalty_rate_pct?: number
          sparkline_points?: NonNullable<Json>
          symbol?: string
          trend_percentage?: number
          unit?: string
          updated_at?: string
          world_market_price_usd?: number
        }
        Relationships: []
      }
      opportunities: {
        Row: {
          approved: boolean
          attachments: NonNullable<Json>
          category: string
          compensation_usd: number
          created_at: string
          deadline: string | null
          deadline_at: string | null
          deliverables: NonNullable<Json>
          description: string
          expiry_notified_at: string | null
          id: string
          is_featured: boolean
          location: string
          moderation_notes: string | null
          opportunity_mode: string
          organization: string
          priority_rank: number
          published_at: string
          publisher_tier: string
          reference_code: string
          rejection_reason: string | null
          requirements: string[]
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          structured_details: NonNullable<Json>
          submission_deadline: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          attachments?: NonNullable<Json>
          category: string
          compensation_usd?: number
          created_at?: string
          deadline?: string | null
          deadline_at?: string | null
          deliverables?: NonNullable<Json>
          description: string
          expiry_notified_at?: string | null
          id?: string
          is_featured?: boolean
          location: string
          moderation_notes?: string | null
          opportunity_mode?: string
          organization: string
          priority_rank?: number
          published_at?: string
          publisher_tier?: string
          reference_code: string
          rejection_reason?: string | null
          requirements?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          structured_details?: NonNullable<Json>
          submission_deadline?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          approved?: boolean
          attachments?: NonNullable<Json>
          category?: string
          compensation_usd?: number
          created_at?: string
          deadline?: string | null
          deadline_at?: string | null
          deliverables?: NonNullable<Json>
          description?: string
          expiry_notified_at?: string | null
          id?: string
          is_featured?: boolean
          location?: string
          moderation_notes?: string | null
          opportunity_mode?: string
          organization?: string
          priority_rank?: number
          published_at?: string
          publisher_tier?: string
          reference_code?: string
          rejection_reason?: string | null
          requirements?: string[]
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          structured_details?: NonNullable<Json>
          submission_deadline?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_transactions: {
        Row: {
          account_or_phone_masked: string | null
          amount_tzs: number | null
          azampay_transaction_id: string | null
          billing_cycle: string | null
          charged_amount: number | null
          charged_currency: string
          clickpesa_control_number: string | null
          clickpesa_order_id: string | null
          created_at: string
          external_id: string | null
          gateway: string
          id: string
          idempotency_key: string | null
          metadata: NonNullable<Json>
          payment_method_label: string | null
          phone_number: string | null
          provider: string | null
          provider_code: string | null
          rail: string | null
          raw_callback: Json | null
          reconciled_at: string | null
          state: string
          status: string
          tier: string | null
          tier_name: string | null
          updated_at: string
          user_id: string
          verified_amount_tzs: number | null
          verified_amount_usd: number | null
          webhook_signature_verified: boolean
        }
        ComputedFields: never
        Insert: {
          account_or_phone_masked?: string | null
          amount_tzs?: number | null
          azampay_transaction_id?: string | null
          billing_cycle?: string | null
          charged_amount?: number | null
          charged_currency?: string
          clickpesa_control_number?: string | null
          clickpesa_order_id?: string | null
          created_at?: string
          external_id?: string | null
          gateway?: string
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          payment_method_label?: string | null
          phone_number?: string | null
          provider?: string | null
          provider_code?: string | null
          rail?: string | null
          raw_callback?: Json | null
          reconciled_at?: string | null
          state?: string
          status?: string
          tier?: string | null
          tier_name?: string | null
          updated_at?: string
          user_id: string
          verified_amount_tzs?: number | null
          verified_amount_usd?: number | null
          webhook_signature_verified?: boolean
        }
        Update: {
          account_or_phone_masked?: string | null
          amount_tzs?: number | null
          azampay_transaction_id?: string | null
          billing_cycle?: string | null
          charged_amount?: number | null
          charged_currency?: string
          clickpesa_control_number?: string | null
          clickpesa_order_id?: string | null
          created_at?: string
          external_id?: string | null
          gateway?: string
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          payment_method_label?: string | null
          phone_number?: string | null
          provider?: string | null
          provider_code?: string | null
          rail?: string | null
          raw_callback?: Json | null
          reconciled_at?: string | null
          state?: string
          status?: string
          tier?: string | null
          tier_name?: string | null
          updated_at?: string
          user_id?: string
          verified_amount_tzs?: number | null
          verified_amount_usd?: number | null
          webhook_signature_verified?: boolean
        }
        Relationships: []
      }
      profiles: {
        Row: {
          applicant_type: string | null
          avatar_url: string | null
          company_name: string | null
          created_at: string | null
          email: string | null
          full_name: string | null
          id: string
          operating_district: string | null
          operating_region: string | null
          phone: string | null
          preferred_currency: string | null
          public_summary: string | null
          role: string | null
          slug: string | null
          status: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string | null
          verification_level: string
          verification_notes: string | null
          verification_status: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          applicant_type?: string | null
          avatar_url?: string | null
          company_name?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          operating_district?: string | null
          operating_region?: string | null
          phone?: string | null
          preferred_currency?: string | null
          public_summary?: string | null
          role?: string | null
          slug?: string | null
          status?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string | null
          verification_level?: string
          verification_notes?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          applicant_type?: string | null
          avatar_url?: string | null
          company_name?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          operating_district?: string | null
          operating_region?: string | null
          phone?: string | null
          preferred_currency?: string | null
          public_summary?: string | null
          role?: string | null
          slug?: string | null
          status?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string | null
          verification_level?: string
          verification_notes?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: []
      }
      projects: {
        Row: {
          approved: boolean
          created_at: string
          id: string
          investment_usd: number
          is_featured: boolean
          licence_reference: string
          licence_type: string
          mineral: string
          moderation_notes: string | null
          region: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_currency: string
          summary: string
          title: string
          updated_at: string
          user_id: string
          verification_level: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          id?: string
          investment_usd?: number
          is_featured?: boolean
          licence_reference: string
          licence_type: string
          mineral: string
          moderation_notes?: string | null
          region: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_currency?: string
          summary: string
          title: string
          updated_at?: string
          user_id?: string
          verification_level?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          id?: string
          investment_usd?: number
          is_featured?: boolean
          licence_reference?: string
          licence_type?: string
          mineral?: string
          moderation_notes?: string | null
          region?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_currency?: string
          summary?: string
          title?: string
          updated_at?: string
          user_id?: string
          verification_level?: string
        }
        Relationships: []
      }
      quote_requests: {
        Row: {
          approved: boolean
          created_at: string
          currency_code: string
          estimated_budget_usd: number
          id: string
          moderation_notes: string | null
          provider_id: string
          provider_name: string
          reviewed_at: string | null
          reviewed_by: string | null
          scope_notes: string
          service_requested: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          currency_code?: string
          estimated_budget_usd?: number
          id?: string
          moderation_notes?: string | null
          provider_id: string
          provider_name: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_notes: string
          service_requested: string
          status?: string
          user_id?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          currency_code?: string
          estimated_budget_usd?: number
          id?: string
          moderation_notes?: string | null
          provider_id?: string
          provider_name?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_notes?: string
          service_requested?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      quotes: {
        Row: {
          approved: boolean
          created_at: string
          currency_code: string
          estimated_budget_usd: number
          id: string
          is_featured: boolean
          moderation_notes: string | null
          provider_id: string
          provider_name: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          scope_notes: string
          service_requested: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          currency_code?: string
          estimated_budget_usd?: number
          id?: string
          is_featured?: boolean
          moderation_notes?: string | null
          provider_id: string
          provider_name: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_notes: string
          service_requested: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          currency_code?: string
          estimated_budget_usd?: number
          id?: string
          is_featured?: boolean
          moderation_notes?: string | null
          provider_id?: string
          provider_name?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_notes?: string
          service_requested?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      saved_search_alerts: {
        Row: {
          category: string | null
          commodity: string | null
          created_at: string
          directory_type: string
          district: string | null
          id: string
          instant_alerts_enabled: boolean
          label: string | null
          region: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          commodity?: string | null
          created_at?: string
          directory_type: string
          district?: string | null
          id?: string
          instant_alerts_enabled?: boolean
          label?: string | null
          region?: string | null
          user_id: string
        }
        Update: {
          category?: string | null
          commodity?: string | null
          created_at?: string
          directory_type?: string
          district?: string | null
          id?: string
          instant_alerts_enabled?: boolean
          label?: string | null
          region?: string | null
          user_id?: string
        }
        Relationships: []
      }
      services: {
        Row: {
          approved: boolean
          attachments: NonNullable<Json>
          certifications: string
          created_at: string
          deadline_at: string | null
          estimated_rate_usd: number
          expertise_area: string
          expiry_notified_at: string | null
          id: string
          is_featured: boolean
          moderation_notes: string | null
          portfolio_links: string
          priority_rank: number
          provider_organization: string
          published_at: string
          publisher_tier: string
          rate_or_pricing_model: string
          reference_code: string
          regional_coverage: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          scope_description: string
          service_name: string
          status: string
          structured_details: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          attachments?: NonNullable<Json>
          certifications?: string
          created_at?: string
          deadline_at?: string | null
          estimated_rate_usd?: number
          expertise_area: string
          expiry_notified_at?: string | null
          id?: string
          is_featured?: boolean
          moderation_notes?: string | null
          portfolio_links?: string
          priority_rank?: number
          provider_organization: string
          published_at?: string
          publisher_tier?: string
          rate_or_pricing_model: string
          reference_code: string
          regional_coverage?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_description: string
          service_name: string
          status?: string
          structured_details?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          approved?: boolean
          attachments?: NonNullable<Json>
          certifications?: string
          created_at?: string
          deadline_at?: string | null
          estimated_rate_usd?: number
          expertise_area?: string
          expiry_notified_at?: string | null
          id?: string
          is_featured?: boolean
          moderation_notes?: string | null
          portfolio_links?: string
          priority_rank?: number
          provider_organization?: string
          published_at?: string
          publisher_tier?: string
          rate_or_pricing_model?: string
          reference_code?: string
          regional_coverage?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scope_description?: string
          service_name?: string
          status?: string
          structured_details?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      subscription_payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          notes: string | null
          payment_method: string
          plan_id: string
          receipt_url: string | null
          reference_code: string
          status: string
          user_id: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          id?: string
          notes?: string | null
          payment_method: string
          plan_id: string
          receipt_url?: string | null
          reference_code: string
          status?: string
          user_id: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          notes?: string | null
          payment_method?: string
          plan_id?: string
          receipt_url?: string | null
          reference_code?: string
          status?: string
          user_id?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          billing_cycle: string
          can_access_data_room: boolean
          can_export_markets: boolean
          id: string
          is_active: boolean
          max_active_listings: number
          max_monthly_rfqs: number
          name: string
          price_tzs: number
          price_usd: number
          sort_order: number
          tagline: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string
          can_access_data_room?: boolean
          can_export_markets?: boolean
          id: string
          is_active?: boolean
          max_active_listings?: number
          max_monthly_rfqs?: number
          name: string
          price_tzs?: number
          price_usd?: number
          sort_order?: number
          tagline: string
          updated_at?: string
        }
        Update: {
          billing_cycle?: string
          can_access_data_room?: boolean
          can_export_markets?: boolean
          id?: string
          is_active?: boolean
          max_active_listings?: number
          max_monthly_rfqs?: number
          name?: string
          price_tzs?: number
          price_usd?: number
          sort_order?: number
          tagline?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_documents: {
        Row: {
          approved: boolean
          classification: string
          content: string
          created_at: string
          id: string
          moderation_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          classification?: string
          content: string
          created_at?: string
          id?: string
          moderation_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          approved?: boolean
          classification?: string
          content?: string
          created_at?: string
          id?: string
          moderation_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_localization_preferences: {
        Row: {
          preferred_currency: string
          preferred_language: string
          unit_basis: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          preferred_currency?: string
          preferred_language?: string
          unit_basis?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          preferred_currency?: string
          preferred_language?: string
          unit_basis?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_notifications: {
        Row: {
          action_url: string | null
          counterparty_id: string
          counterparty_name: string | null
          created_at: string
          deadline_at: string | null
          email_queued_at: string | null
          id: string
          is_read: boolean
          listing_id: string
          listing_type: string
          message: string | null
          notification_type: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_url?: string | null
          counterparty_id: string
          counterparty_name?: string | null
          created_at?: string
          deadline_at?: string | null
          email_queued_at?: string | null
          id?: string
          is_read?: boolean
          listing_id: string
          listing_type: string
          message?: string | null
          notification_type?: string
          title: string
          user_id: string
        }
        Update: {
          action_url?: string | null
          counterparty_id?: string
          counterparty_name?: string | null
          created_at?: string
          deadline_at?: string | null
          email_queued_at?: string | null
          id?: string
          is_read?: boolean
          listing_id?: string
          listing_type?: string
          message?: string | null
          notification_type?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          avatar_url: string | null
          company_name: string | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          phone: string | null
          preferred_currency: string
          role: string
          slug: string | null
          status: string
          updated_at: string
          verification_notes: string | null
          verification_status: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          company_name?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          phone?: string | null
          preferred_currency?: string
          role?: string
          slug?: string | null
          status?: string
          updated_at?: string
          verification_notes?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          avatar_url?: string | null
          company_name?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          preferred_currency?: string
          role?: string
          slug?: string | null
          status?: string
          updated_at?: string
          verification_notes?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: []
      }
      user_projects: {
        Row: {
          approved: boolean
          created_at: string
          id: string
          investment_usd: number
          licence_reference: string
          licence_type: string
          mineral: string
          moderation_notes: string | null
          region: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_currency: string
          summary: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          created_at?: string
          id?: string
          investment_usd: number
          licence_reference: string
          licence_type: string
          mineral: string
          moderation_notes?: string | null
          region: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_currency?: string
          summary: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          approved?: boolean
          created_at?: string
          id?: string
          investment_usd?: number
          licence_reference?: string
          licence_type?: string
          mineral?: string
          moderation_notes?: string | null
          region?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_currency?: string
          summary?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          billing_cycle: string
          created_at: string
          expires_at: string
          id: string
          payment_gateway: string
          payment_method: string | null
          payment_provider: string | null
          payment_rail: string
          payment_reference: string | null
          plan_id: string
          price_tzs: number
          price_usd: number
          starts_at: string
          status: string
          tier_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string
          created_at?: string
          expires_at?: string
          id?: string
          payment_gateway?: string
          payment_method?: string | null
          payment_provider?: string | null
          payment_rail?: string
          payment_reference?: string | null
          plan_id?: string
          price_tzs?: number
          price_usd?: number
          starts_at?: string
          status?: string
          tier_name?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          billing_cycle?: string
          created_at?: string
          expires_at?: string
          id?: string
          payment_gateway?: string
          payment_method?: string | null
          payment_provider?: string | null
          payment_rail?: string
          payment_reference?: string | null
          plan_id?: string
          price_tzs?: number
          price_usd?: number
          starts_at?: string
          status?: string
          tier_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          email: string
          full_name: string | null
          id: string
          preferred_currency: string | null
          role: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          preferred_currency?: string | null
          role?: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          preferred_currency?: string | null
          role?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      verification_submissions: {
        Row: {
          applicant_type: string
          company_name: string
          created_at: string
          document_mime: string | null
          document_name: string | null
          document_size_bytes: number | null
          document_storage_path: string | null
          documents: NonNullable<Json>
          id: string
          licence_reference: string | null
          notes: string | null
          phone: string | null
          requested_level: string
          reviewed_at: string | null
          reviewed_by: string | null
          reviewer_notes: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          applicant_type?: string
          company_name: string
          created_at?: string
          document_mime?: string | null
          document_name?: string | null
          document_size_bytes?: number | null
          document_storage_path?: string | null
          documents?: NonNullable<Json>
          id?: string
          licence_reference?: string | null
          notes?: string | null
          phone?: string | null
          requested_level?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_notes?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          applicant_type?: string
          company_name?: string
          created_at?: string
          document_mime?: string | null
          document_name?: string | null
          document_size_bytes?: number | null
          document_storage_path?: string | null
          documents?: NonNullable<Json>
          id?: string
          licence_reference?: string | null
          notes?: string | null
          phone?: string | null
          requested_level?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          reviewer_notes?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_review_subscription_payment: {
        Args: { p_decision: string; p_notes?: string; p_payment_id: string }
        Returns: Json
      }
      auto_pause_ineligible_listings: {
        Args: { p_uid: string }
        Returns: number
      }
      can_access_jv_data_room: { Args: { uid: string }; Returns: boolean }
      can_access_paid_markets_map: { Args: { uid?: string }; Returns: boolean }
      can_create_listing: { Args: { uid: string }; Returns: boolean }
      can_create_saved_search_alert: {
        Args: { p_instant_enabled: boolean; uid: string }
        Returns: boolean
      }
      can_follow_counterparty: {
        Args: { p_instant_enabled: boolean; uid: string }
        Returns: boolean
      }
      can_submit_listing_inquiry: { Args: { uid: string }; Returns: boolean }
      can_submit_rfq: { Args: { uid: string }; Returns: boolean }
      close_expired_procurement_tenders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      ensure_my_public_profile_slug: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      generate_unique_profile_slug: {
        Args: { p_name: string; p_uid: string }
        Returns: string
      }
      get_accounts_billing_ledger: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_state: string
          email: string
          expires_at: string
          full_name: string
          payment_method: string
          payment_reference: string
          plan_id: string
          plan_name: string
          starts_at: string
          total_payments: number
          user_id: string
        }[]
      }
      get_network_supply_intelligence: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_opportunity_data_room_summary: {
        Args: { p_opportunity_id: string }
        Returns: Json
      }
      get_protected_counterparty_contact: {
        Args: { p_counterparty_id: string }
        Returns: Json
      }
      get_public_counterparty_profile: {
        Args: { p_slug: string }
        Returns: Json
      }
      get_public_opportunities_feed: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_public_services_feed: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_user_entitlement: { Args: { uid: string }; Returns: Json }
      get_user_entitlements: { Args: { uid: string }; Returns: Json }
      has_approved_jv_data_room_access: {
        Args: { p_opportunity_id: string; p_uid: string }
        Returns: boolean
      }
      is_active_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_active_paid_subscriber: { Args: { uid: string }; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_billing_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_eligible_live_publisher: { Args: { uid: string }; Returns: boolean }
      is_platform_admin: { Args: { uid: string }; Returns: boolean }
      is_verified_opportunity_owner: {
        Args: { p_opportunity_id: string; p_uid: string }
        Returns: boolean
      }
      is_verified_publisher: { Args: { uid: string }; Returns: boolean }
      normalize_tz_region_label: {
        Args: { p_fallback_location: string; p_structured_region: string }
        Returns: string
      }
      owner_set_listing_status: {
        Args: { p_action: string; p_listing_id: string; p_listing_type: string }
        Returns: Json
      }
      owner_update_listing_details: {
        Args: {
          p_deadline_at?: string
          p_description: string
          p_listing_id: string
          p_listing_type: string
          p_location: string
          p_title: string
          p_update_deadline?: boolean
        }
        Returns: Json
      }
      process_listing_expiry_notices: {
        Args: { p_window_hours?: number }
        Returns: Json
      }
      purge_expired_listings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      reconcile_clickpesa_payment: {
        Args: {
          p_clickpesa_order_id: string
          p_new_state?: string
          p_signature_verified: boolean
        }
        Returns: Json
      }
      resolve_publisher_priority: {
        Args: { uid: string }
        Returns: {
          is_priority: boolean
          priority_rank: number
          tier: string
        }[]
      }
      resolve_verified_counterparty_avatars: {
        Args: { p_user_ids: string[] }
        Returns: {
          avatar_url: string
          user_id: string
        }[]
      }
      resolve_verified_counterparty_slugs: {
        Args: { p_user_ids: string[] }
        Returns: {
          display_name: string
          slug: string
          user_id: string
        }[]
      }
      run_listing_lifecycle_maintenance: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      slugify_counterparty_name: { Args: { p_raw: string }; Returns: string }
      update_my_profile_avatar: {
        Args: { p_avatar_url: string }
        Returns: Json
      }
      upsert_live_mineral_spot: {
        Args: {
          p_feed_source?: string
          p_symbol: string
          p_trend_pct: number
          p_world_spot_usd: number
        }
        Returns: {
          buying_centre_price_usd: number
          category: string
          change_24h_usd: number | null
          day_high_usd: number | null
          day_low_usd: number | null
          day_open_usd: number | null
          exchange_desk: string | null
          feed_source: string | null
          id: string
          inspection_fee_pct: number
          last_synced_at: string | null
          local_market_price_usd: number
          local_statutory_unit: string
          mineral_name: string
          producing_regions: string
          purity_note: string
          royalty_rate_pct: number
          sparkline_points: NonNullable<Json>
          symbol: string
          trend_percentage: number
          unit: string
          updated_at: string
          world_market_price_usd: number
        }
        SetofOptions: {
          from: "*"
          to: "mineral_prices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
