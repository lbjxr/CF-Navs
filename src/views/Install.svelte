<svelte:options runes />

<script lang="ts">
  import './setupPages.css'
  import { SETUP_TOKEN_ASCII_ERROR, isAsciiPrintableToken } from '../lib/setupTokenInput'

  type InstallViewMode =
    | 'needs_install'
    | 'setup_token_missing'
    | 'bindings_missing'
    | 'database_unreachable'
    | 'session_store_unreachable'
    | 'status_error'

  interface Props {
    mode?: InstallViewMode
    missingBindings?: Array<'DB' | 'SESSION'>
    schemaVersion?: number | null
    installing?: boolean
    error?: string
    onInstall: (value: {
      setupToken: string
      username: string
      password: string
    }) => Promise<void> | void
    onRetryStatus: () => Promise<void> | void
  }

  let {
    mode = 'needs_install',
    missingBindings = [],
    schemaVersion = null,
    installing = false,
    error = '',
    onInstall,
    onRetryStatus,
  }: Props = $props()

  let setupToken = $state('')
  let username = $state('admin')
  let password = $state('')
  let passwordConfirmation = $state('')
  let localError = $state('')

  function configurationCopy(): { title: string; message: string; action: string } {
    if (mode === 'setup_token_missing') {
      return {
        title: '还缺少部署密钥',
        message: '请在 Cloudflare Worker 中添加加密密钥 SETUP_TOKEN，重新部署后再检查。',
        action: '重新检查配置',
      }
    }
    if (mode === 'bindings_missing') {
      return {
        title: '还缺少存储绑定',
        message: `请在 Cloudflare 中配置 ${missingBindings.join('、') || 'DB / SESSION'} 绑定，重新部署后再检查。`,
        action: '重新检查绑定',
      }
    }
    if (mode === 'database_unreachable') {
      return {
        title: '数据库暂时不可用',
        message: 'DB 绑定已经存在，但当前无法访问 D1。请检查 Cloudflare 服务和绑定配置。',
        action: '重试数据库检查',
      }
    }
    if (mode === 'status_error') {
      return {
        title: '无法检查安装状态',
        message: '安装状态接口暂时无法访问。普通应用数据尚未加载，可以安全地重新检查。',
        action: '重新检查安装状态',
      }
    }
    return {
      title: '会话存储暂时不可用',
      message: 'SESSION 绑定已经存在，但当前无法访问 KV。请检查 Cloudflare 服务和绑定配置。',
      action: '重试会话存储检查',
    }
  }

  const formError = $derived(localError || error)
  const configuration = $derived(mode === 'needs_install' ? null : configurationCopy())

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    localError = ''

    if (!setupToken.trim()) {
      localError = '请输入部署时配置的 SETUP_TOKEN。'
      return
    }
    if (!isAsciiPrintableToken(setupToken.trim())) {
      localError = SETUP_TOKEN_ASCII_ERROR
      return
    }
    if (!username.trim()) {
      localError = '请输入管理员用户名。'
      return
    }
    if (password.length < 12) {
      localError = '管理员密码至少需要 12 个字符。'
      return
    }
    if (password !== passwordConfirmation) {
      localError = '两次输入的管理员密码不一致。'
      return
    }

    await onInstall({
      setupToken: setupToken.trim(),
      username: username.trim(),
      password,
    })
  }
</script>

<svelte:head>
  <title>安装 CF-Navs</title>
</svelte:head>

<main data-setup-page class="install-page setup-page" aria-labelledby="install-title">
  <section class="install-card setup-card">
    <div class="install-intro setup-intro">
      <div class="install-mark setup-mark" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <p class="install-kicker setup-kicker">CF-Navs · 首次运行</p>
      <h1 id="install-title">建立你的导航站</h1>
      <p class="install-lead setup-lead">创建第一个管理员账号。安装完成后，当前浏览器会直接进入已登录状态。</p>

      <ol class="install-steps setup-steps" aria-label="安装步骤">
        <li class="is-active"><span>1</span><strong>验证部署密钥</strong></li>
        <li><span>2</span><strong>创建管理员</strong></li>
        <li><span>3</span><strong>进入导航站</strong></li>
      </ol>
    </div>

    {#if configuration}
      <div class="install-form configuration-panel setup-form" aria-live="polite">
        <p class="configuration-label">需要完成 Cloudflare 配置</p>
        <h2>{configuration.title}</h2>
        <p>{configuration.message}</p>
        {#if schemaVersion !== null}
          <p class="schema-note">已检测到数据库结构版本 {schemaVersion}，现有数据不会被覆盖。</p>
        {/if}
        {#if error}
          <div class="install-error setup-error" role="alert">
            <strong>检查未完成</strong>
            <span>{error}</span>
          </div>
        {/if}
        <button class="install-submit setup-submit" type="button" onclick={onRetryStatus}>{configuration.action}</button>
      </div>
    {:else}
      <form class="install-form setup-form" aria-busy={installing} onsubmit={handleSubmit}>
        <div class="field">
        <label for="setup-token">部署密钥</label>
        <input
          id="setup-token"
          name="setup-token"
          type="password"
          bind:value={setupToken}
          autocomplete="off"
          spellcheck="false"
          required
          disabled={installing}
          aria-describedby="setup-token-hint"
        />
        <p id="setup-token-hint">输入 Worker 环境中配置的 SETUP_TOKEN。密钥只随本次请求发送，不会保存在浏览器中。</p>
      </div>

      <div class="field">
        <label for="install-username">管理员用户名</label>
        <input
          id="install-username"
          name="username"
          bind:value={username}
          autocomplete="username"
          maxlength="64"
          required
          disabled={installing}
        />
      </div>

      <div class="password-grid">
        <div class="field">
          <label for="install-password">管理员密码</label>
          <input
            id="install-password"
            name="password"
            type="password"
            bind:value={password}
            autocomplete="new-password"
            minlength="12"
            maxlength="256"
            required
            disabled={installing}
          />
        </div>
        <div class="field">
          <label for="install-password-confirmation">再次输入密码</label>
          <input
            id="install-password-confirmation"
            name="password-confirmation"
            type="password"
            bind:value={passwordConfirmation}
            autocomplete="new-password"
            minlength="12"
            maxlength="256"
            required
            disabled={installing}
          />
        </div>
      </div>

      {#if formError}
        <div class="install-error setup-error" role="alert">
          <strong>安装未完成</strong>
          <span>{formError}</span>
          <button type="button" onclick={onRetryStatus} disabled={installing}>重新检查安装状态</button>
        </div>
      {/if}

        <button class="install-submit setup-submit" type="submit" disabled={installing}>
          {installing ? '正在创建管理员…' : '完成安装并登录'}
        </button>
      </form>
    {/if}
  </section>
</main>

<style>
  h1 { margin: 0; max-width: 10ch; color: #f8fafc; font-size: clamp(2rem, 4.5vw, 3.7rem); line-height: 0.98; letter-spacing: -0.055em; }
  .configuration-panel .configuration-label { color: #5eead4; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
  .configuration-panel .schema-note { color: #7dd3fc; font-size: 0.8rem; }
  .install-error button { justify-self: start; padding: 4px 0; color: #fda4af; border: 0; background: transparent; text-decoration: underline; cursor: pointer; }

  @media (max-width: 760px) {
    .install-card { grid-template-columns: 1fr; }
    h1 { max-width: none; }
    .password-grid { grid-template-columns: 1fr; }
  }
</style>
