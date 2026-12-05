/**
 * Pure safety checks for the smoke suite's service-role client. The suite creates and purges
 * real rows, so it must never point at the production project, and (when the ref is given)
 * only at the project it was told to use. Kept free of Playwright imports so a unit test can
 * load it under tsx.
 */

/** hudo-prod. The smoke suite must never run against it, whatever else is configured. */
export const PROD_SUPABASE_REF = 'ljesrugaovuoyqhitlsj'

export function assertSmokeSupabaseProject(url: string, expectedRef?: string): void {
  let host: string
  try {
    host = new URL(url).host.toLowerCase()
  } catch {
    // Never echo the value: it is only expected to be a URL, but do not risk printing a secret.
    throw new Error('SMOKE_SUPABASE_URL is not a valid URL')
  }
  if (host === `${PROD_SUPABASE_REF}.supabase.co`) {
    throw new Error('SMOKE_SUPABASE_URL points at the production project; the smoke suite refuses')
  }
  if (expectedRef && host !== `${expectedRef.toLowerCase()}.supabase.co`) {
    throw new Error('SMOKE_SUPABASE_URL host does not match SMOKE_SUPABASE_PROJECT_REF')
  }
  if (expectedRef && expectedRef.toLowerCase() === PROD_SUPABASE_REF) {
    throw new Error('SMOKE_SUPABASE_PROJECT_REF is the production project; the smoke suite refuses')
  }
}
