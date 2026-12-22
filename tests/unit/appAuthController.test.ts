import { describe, expect, it, vi } from 'vitest'
import {
  createAuthController,
  createAuthViewIntent,
  logoutRevocationWarning,
  type AuthControllerDeps,
} from '../../src/lib/appAuthController'
import { createSettingsController, type SettingsControllerDeps } from '../../src/lib/appSettingsController'
import type { AppView } from '../../src/lib/appNavigation'

function host(publicMode: boolean | undefined, currentView: AppView = 'home') {
  const state = { loginModalOpen: false, currentView }
  let loggedIn = false
  const deps: AuthControllerDeps = {
    authViewIntent: createAuthViewIntent(),
    authStore: {
      login: vi.fn(async () => { loggedIn = true }),
      logout: vi.fn(async () => { loggedIn = false; return { revoked: true } as const }),
      resetError: vi.fn(),
    },
    isLoggedIn: () => loggedIn,
    isAdminPath: () => false,
    getCanSeeHome: () => Boolean(publicMode || loggedIn),
    getPublicMode: () => publicMode,
    readAdminState: () => ({ loaded: true, data: { settings: null } }),
    setSession: (session) => { loggedIn = Boolean(session) },
    resetAdminData: vi.fn(),
    clearCachedAdminData: vi.fn(async () => {}),
    refreshLoggedInData: vi.fn(async () => {}),
    confirmLoggedInDataAfterLocalMutation: vi.fn(async () => {}),
    refreshPublicData: vi.fn(async () => {}),
    applyConfigFromSettings: vi.fn(),
    ensureLazyComponent: vi.fn(async () => {}),
    replacePath: vi.fn(),
    enterRecover: vi.fn(),
    resetCategories: vi.fn(),
    resetSettings: vi.fn(),
    resetBookmarks: vi.fn(),
    setRootError: vi.fn(),
    setLoginModalOpen: vi.fn((open) => { state.loginModalOpen = open }),
    setCurrentView: vi.fn((view) => { state.currentView = view }),
  }
  return { state, deps, controller: createAuthController(deps) }
}

describe('opening login through the auth controller', () => {
  it('on public site: opens modal without changing view', async () => {
    const { controller, state, deps } = host(true)
    await controller.openLogin()
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('home')
    expect(deps.setCurrentView).not.toHaveBeenCalled()
  })

  it('on private site: opens modal and forces login view', async () => {
    const { controller, state } = host(false)
    await controller.openLogin()
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('login')
  })

  it('preserves currentView when canSeeHome is true', async () => {
    const { controller, state, deps } = host(true, 'admin')
    await controller.openLogin()
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('admin')
    expect(deps.setCurrentView).not.toHaveBeenCalled()
  })
})

describe('closing login through the auth controller', () => {
  it('on public site: closes modal, no view change', async () => {
    const { controller, state, deps } = host(true)
    state.loginModalOpen = true
    await controller.closeLogin()
    expect(state.loginModalOpen).toBe(false)
    expect(deps.setCurrentView).not.toHaveBeenCalled()
  })

  it('on private site: keeps modal open and forces login', async () => {
    const { controller, state } = host(false)
    await controller.closeLogin()
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('login')
  })
})

describe('successful login through the auth controller', () => {
  it('closes modal and navigates to home', async () => {
    const { controller, state } = host(false, 'login')
    state.loginModalOpen = true
    await controller.login({ username: 'synthetic-admin', password: 'synthetic-password' })
    expect(state.loginModalOpen).toBe(false)
    expect(state.currentView).toBe('home')
  })
})

describe('logout through the auth controller', () => {
  it('public mode enabled: lands on home without login modal', async () => {
    const { controller, state } = host(true, 'admin')
    await controller.logout()
    expect(state.loginModalOpen).toBe(false)
    expect(state.currentView).toBe('home')
  })

  it('public mode disabled: lands on login view with modal open', async () => {
    const { controller, state } = host(false, 'admin')
    await controller.logout()
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('login')
  })

  it('public mode unknown (undefined): defaults to home (public assumption), no modal', async () => {
    const { controller, state } = host(undefined, 'admin')
    await controller.logout()
    expect(state.loginModalOpen).toBe(false)
    expect(state.currentView).toBe('home')
  })
})

describe('logoutRevocationWarning', () => {
  it('says nothing when the server revoked the token', () => {
    expect(logoutRevocationWarning({ revoked: true })).toBeNull()
  })

  it('says nothing when there was no server round trip', () => {
    // 本地没有会话可退，或请求本身失败：无从判断服务端状态，不要凭空警告。
    expect(logoutRevocationWarning(null)).toBeNull()
  })

  it('warns with the cause and the actionable remedy when the store is down', () => {
    const warning = logoutRevocationWarning({ revoked: false, reason: 'store_unavailable' })
    expect(warning).toContain('会话存储暂时不可用')
    expect(warning).toContain('修改密码')
  })

  it('distinguishes a missing binding from a failed write', () => {
    const unavailable = logoutRevocationWarning({ revoked: false, reason: 'store_unavailable' })
    const unconfigured = logoutRevocationWarning({ revoked: false, reason: 'store_unconfigured' })
    expect(unconfigured).toContain('部署缺少 D1 或 SESSION 绑定')
    expect(unconfigured).not.toBe(unavailable)
  })

  it('still warns when the reason is one this client does not know', () => {
    // reason 来自网络响应。未知取值不能退化成 "undefined" 文案，也不能静默。
    const warning = logoutRevocationWarning({ revoked: false, reason: 'future_reason' } as never)
    expect(warning).toContain('未能作废')
    expect(warning).not.toContain('undefined')
  })
})

describe('password change through the settings controller', () => {
  it('opens login modal and forces login view', async () => {
    const { state, deps: authDeps } = host(true, 'admin')
    const deps: SettingsControllerDeps = {
      ...authDeps,
      onChange: vi.fn(),
      api: { settings: { update: vi.fn() }, auth: { changePassword: vi.fn(async () => null) } },
      getAdminData: () => ({ categories: [], bookmarks: [], settings: null }),
      requestConfirmation: vi.fn(async () => true),
      applyLocalSettings: vi.fn(async () => {}),
      applyLoggedInData: vi.fn(),
      persistCurrentAdminData: vi.fn(async () => {}),
      refreshAdminDataAfterMutation: vi.fn(async () => {}),
    }
    await createSettingsController(deps).changePassword({ current_password: 'synthetic-old', new_password: 'synthetic-new' })
    expect(state.loginModalOpen).toBe(true)
    expect(state.currentView).toBe('login')
  })
})

describe('auth changing reset behavior', () => {
  it('resets every editor, admin data and private snapshot through logout', async () => {
    const { controller, deps } = host(true, 'admin')
    await controller.logout()
    expect(deps.resetCategories).toHaveBeenCalledOnce()
    expect(deps.resetBookmarks).toHaveBeenCalledOnce()
    expect(deps.resetSettings).toHaveBeenCalledOnce()
    expect(deps.resetAdminData).toHaveBeenCalledOnce()
    expect(deps.clearCachedAdminData).toHaveBeenCalledOnce()
  })
})

describe('auth controller UI writes', () => {
  it('writes both modal and destination when login completes', async () => {
    const { controller, state, deps } = host(true, 'login')
    state.loginModalOpen = true
    await controller.login({ username: 'synthetic-admin', password: 'synthetic-password' })
    expect(deps.setLoginModalOpen).toHaveBeenCalledWith(false)
    expect(deps.setCurrentView).toHaveBeenCalledWith('home')
  })

  it('leaves the destination untouched when opening a public login modal', async () => {
    const { controller, deps } = host(true)
    await controller.openLogin()
    expect(deps.setLoginModalOpen).toHaveBeenCalledWith(true)
    expect(deps.setCurrentView).not.toHaveBeenCalled()
  })
})


describe('auth view intent ownership', () => {
  it('allows an unchanged logout to apply its view', () => {
    const intent = createAuthViewIntent()
    expect(intent.begin()()).toBe(true)
  })
  it('invalidates an older completion when a newer logout starts', () => {
    const intent = createAuthViewIntent(), old = intent.begin(), current = intent.begin()
    expect(old()).toBe(false)
    expect(current()).toBe(true)
  })
  it('does not revive a stale intent after an open-close-open sequence', () => {
    const intent = createAuthViewIntent(), old = intent.begin()
    intent.invalidate(); intent.invalidate(); intent.invalidate()
    expect(old()).toBe(false)
    expect(intent.begin()()).toBe(true)
  })
  it('preserves typed login state when public refresh resolves after a new action', async () => {
    const intent = createAuthViewIntent(), current = intent.begin()
    let finish!: () => void
    const pending = new Promise<void>(resolve => { finish = resolve })
    let login = false, text = ''
    const logout = pending.then(() => { if (current()) { login = false; text = '' } })
    intent.invalidate(); login = true; text = 'Synthetic login draft'
    finish(); await logout
    expect({ login, text }).toEqual({ login: true, text: 'Synthetic login draft' })
  })
})
