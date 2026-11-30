import { createClient } from 'npm:@supabase/supabase-js@2.117.2'
import { createResetHandler } from './handler.js'

Deno.serve(createResetHandler({ createClient, env: (name: string) => Deno.env.get(name) }))
