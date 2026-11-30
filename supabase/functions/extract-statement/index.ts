import { createClient } from 'npm:@supabase/supabase-js@2.117.2'
import { createExtractionHandler } from '../extract-expenses/handler.js'
import {
  statementSchema,
  statementInstructions,
  normalizeStatement,
  getStatementInstructions,
} from './statement.js'

Deno.serve(
  createExtractionHandler({
    createClient,
    env: (name: string) => Deno.env.get(name),
    fetchImpl: fetch,
    extraction: {
      schema: statementSchema,
      instructions: statementInstructions,
      normalize: normalizeStatement,
      getInstructions: getStatementInstructions,
    },
  }),
)
