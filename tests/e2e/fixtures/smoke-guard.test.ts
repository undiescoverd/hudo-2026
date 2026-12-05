import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { assertSmokeSupabaseProject, PROD_SUPABASE_REF } from './smoke-guard'

const STAGING = 'egabjtxrrcuzooyclwgw'

describe('assertSmokeSupabaseProject', () => {
  it('accepts a matching project', () => {
    assert.doesNotThrow(() => assertSmokeSupabaseProject(`https://${STAGING}.supabase.co`, STAGING))
  })

  it('accepts any non-prod URL when no ref is given (local runs)', () => {
    assert.doesNotThrow(() =>
      assertSmokeSupabaseProject('https://xyeqnjboqimvhdwnyqbt.supabase.co')
    )
  })

  it('refuses a host that does not match the ref', () => {
    assert.throws(
      () => assertSmokeSupabaseProject('https://xyeqnjboqimvhdwnyqbt.supabase.co', STAGING),
      /does not match/
    )
  })

  it('always refuses the production project, with or without a ref', () => {
    const prod = `https://${PROD_SUPABASE_REF}.supabase.co`
    assert.throws(() => assertSmokeSupabaseProject(prod), /production/)
    assert.throws(() => assertSmokeSupabaseProject(prod, PROD_SUPABASE_REF), /production/)
    assert.throws(() => assertSmokeSupabaseProject(prod.toUpperCase().replace('HTTPS', 'https')))
  })

  it('refuses the production ref even when the URL differs', () => {
    assert.throws(() => assertSmokeSupabaseProject('https://example.test', PROD_SUPABASE_REF))
  })

  it('rejects a non-URL without echoing it', () => {
    assert.throws(
      () => assertSmokeSupabaseProject('super-secret-value'),
      (e: Error) => /not a valid URL/.test(e.message) && !e.message.includes('super-secret')
    )
  })
})
