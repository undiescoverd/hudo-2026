import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  initialsOf,
  isActivePath,
  isNavItemActive,
  isSettingsActive,
  isStaffRole,
  isTalentRole,
  showBillingLink,
  showTalentTabBar,
} from './nav-rules'

describe('nav rules', () => {
  it('isStaffRole is an explicit set that fails closed', () => {
    for (const r of ['owner', 'admin_agent', 'agent']) assert.equal(isStaffRole(r), true, r)
    for (const r of ['talent', 'guest', 'mystery', '']) assert.equal(isStaffRole(r), false, r)
    assert.equal(isTalentRole('talent'), true)
    assert.equal(isTalentRole('mystery'), false)
  })

  it('showBillingLink needs staff + billing on + billing access', () => {
    assert.equal(showBillingLink('owner', true, true), true)
    assert.equal(showBillingLink('admin_agent', true, true), true)
    assert.equal(showBillingLink('admin_agent', true, false), false)
    assert.equal(showBillingLink('owner', false, true), false)
    assert.equal(showBillingLink('agent', true, false), false)
    assert.equal(showBillingLink('talent', true, true), false)
    assert.equal(showBillingLink('mystery', true, true), false)
  })

  it('active-path helpers', () => {
    assert.equal(isActivePath('/videos/1', '/videos'), true)
    assert.equal(isActivePath('/videosX', '/videos'), false)
    assert.equal(isSettingsActive('/settings'), true)
    assert.equal(isSettingsActive('/settings/team'), true)
    assert.equal(isSettingsActive('/settings/billing'), false)
    assert.equal(isNavItemActive('/settings/team', '/settings'), true)
    assert.equal(isNavItemActive('/settings/billing', '/settings'), false)
    assert.equal(isNavItemActive('/settings/billing', '/settings/billing'), true)
    assert.equal(isNavItemActive('/dashboard', '/videos'), false)
  })

  it('showTalentTabBar: talent only, never under /videos', () => {
    assert.equal(showTalentTabBar('talent', '/dashboard'), true)
    assert.equal(showTalentTabBar('talent', '/upload'), true)
    assert.equal(showTalentTabBar('talent', '/videos/abc'), false)
    assert.equal(showTalentTabBar('talent', '/videosx'), true)
    assert.equal(showTalentTabBar('mystery', '/dashboard'), false)
    assert.equal(showTalentTabBar('owner', '/dashboard'), false)
  })

  it('initialsOf', () => {
    assert.equal(initialsOf('Jo Bloggs'), 'JB')
    assert.equal(initialsOf('jo'), 'J')
    assert.equal(initialsOf('  '), '?')
  })
})
