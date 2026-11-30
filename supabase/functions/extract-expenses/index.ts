import { createClient } from 'npm:@supabase/supabase-js@2.117.2'
import { createExtractionHandler } from './handler.js'

Deno.serve(
  createExtractionHandler({
    createClient,
    env: (name: string) => Deno.env.get(name),
    fetchImpl: fetch,
  }),
)
