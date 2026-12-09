<svelte:options runes />

<script lang="ts">
  import './setupPages.css'
  import { api, getErrorMessage } from '../lib/api'
  import { ApiError } from '../lib/api'
  import { ErrCode, type LoginResp } from '../../shared/types'
  import { SETUP_TOKEN_ASCII_ERROR, isAsciiPrintableToken } from '../lib/setupTokenInput'

  interface Props {
    onRecovered: (session: LoginResp) => Promise<void> | void
    onGoInstall: () => void
    onCancel: () => void
  }

  let { onRecovered, onGoInstall, onCancel }: Props = $props()

  const MIN_PASSWORD_LENGTH = 8
  const MAX_PASSWORD_LENGTH = 12

  let setupToken = $state('')
  let password = $state('')
  let passwordConfirmation = $state('')
  let submitting = $state(false)
  let localError = $state('')
  let serverError = $state('')
  let tokenHint = $state(false)

  function countCharClasses(value: string): number {
    let classes = 0
    if (/[a-z]/.test(value)) classes++
    if (/[A-Z]/.test(value)) classes++
    if (/[0-9]/.test(value)) classes++
    if (/[^a-zA-Z0-9]/.test(value)) classes++
    return classes
  }

  const formError = $derived(localError || serverError)

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    localError = ''
    serverError = ''
    tokenHint = false

    if (!setupToken.trim()) {
      localError = '请输入部署时配置的 SETUP_TOKEN。'
      return
    }
    if (!isAsciiPrintableToken(setupToken.trim())) {
      localError = SETUP_TOKEN_ASCII_ERROR
      return
    }
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      localError = `新密码需为 ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} 位。`
      return
    }
    if (countCharClasses(password) < 2) {
      localError = '新密码需包含至少两类字符（小写、大写、数字、符号）。'
      return
    }
    if (password !== passwordConfirmation) {
      localError = '两次输入的新密码不一致。'
      return
    }

    submitting = true
    try {
      const session = await api.auth.recover({ password }, setupToken.trim())
      await onRecovered(session)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === ErrCode.UNAUTHORIZED) {
          serverError = '令牌无效或未配置。'
          tokenHint = true
        } else if (error.code === ErrCode.RATE_LIMITED) {
          serverError = '尝试过于频繁，请稍后再试。'
        } else if (error.code === ErrCode.BAD_REQUEST && error.message === 'not installed') {
          serverError = '站点尚未安装，请先完成初始化。'
        } else {
          serverError = getErrorMessage(error)
        }
      } else {
        serverError = getErrorMessage(error)
      }
    } finally {
      submitting = false
    }
  }
</script>

<svelte:head>
  <title>重置管理员密码 · CF-Navs</title>
</svelte:head>

<main data-setup-page class="recover-page setup-page" aria-labelledby="recover-title">
  <section class="recover-card setup-card">
    <div class="recover-intro setup-intro">
      <div class="recover-mark setup-mark" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <p class="recover-kicker setup-kicker">CF-Navs · 密码恢复</p>
      <h1 id="recover-title">重置管理员密码</h1>
      <p class="recover-lead setup-lead">使用部署时配置的 SETUP_TOKEN 验证身份，为导航站设置新的管理员密码。重置成功后所有现有登录会话将失效。</p>

      <ol class="recover-steps setup-steps" aria-label="恢复步骤">
        <li class="is-active"><span>1</span><strong>输入部署令牌</strong></li>
        <li><span>2</span><strong>设置新密码</strong></li>
        <li><span>3</span><strong>重置并登录</strong></li>
      </ol>
    </div>

    <form class="recover-form setup-form" aria-busy={submitting} onsubmit={handleSubmit}>
      <p class="configuration-label">身份验证</p>
      <h2>重置密码</h2>
      <p class="recover-note-text">用户名保持不变，本页面只重置密码。</p>

      <div class="field">
        <label for="recover-token">部署密钥</label>
        <input
          id="recover-token"
          name="setup-token"
          type="password"
          bind:value={setupToken}
          autocomplete="off"
          spellcheck="false"
          required
          disabled={submitting}
          aria-describedby="recover-token-hint"
        />
        <p id="recover-token-hint">输入 Worker 环境中配置的 SETUP_TOKEN。密钥只随本次请求发送，不会保存在浏览器中。</p>
      </div>

      <div class="password-grid">
        <div class="field">
          <label for="recover-password">新密码</label>
          <input
            id="recover-password"
            name="password"
            type="password"
            bind:value={password}
            autocomplete="new-password"
            minlength={MIN_PASSWORD_LENGTH}
            maxlength={MAX_PASSWORD_LENGTH}
            required
            disabled={submitting}
            aria-describedby="recover-password-hint"
          />
          <p id="recover-password-hint">8–12 位，至少包含两类字符。</p>
        </div>
        <div class="field">
          <label for="recover-password-confirmation">再次输入新密码</label>
          <input
            id="recover-password-confirmation"
            name="password-confirmation"
            type="password"
            bind:value={passwordConfirmation}
            autocomplete="new-password"
            minlength={MIN_PASSWORD_LENGTH}
            maxlength={MAX_PASSWORD_LENGTH}
            required
            disabled={submitting}
          />
        </div>
      </div>

      {#if formError}
        <div class="recover-error setup-error" role="alert">
          <strong>重置未完成</strong>
          <span>{formError}</span>
          {#if tokenHint}
            <span class="recover-error-hint">若忘记原令牌，可在 Cloudflare 后台「设置 → 变量和密钥 → 生产环境」新增或编辑类型为「密钥」的 SETUP_TOKEN，重新部署后再用新值重置。</span>
          {/if}
        </div>
      {/if}

      <button class="recover-submit setup-submit" type="submit" disabled={submitting}>
        {submitting ? '正在重置…' : '重置并登录'}
      </button>
      <div class="recover-links">
        <button type="button" class="recover-link" onclick={onCancel} disabled={submitting}>返回登录</button>
        <button type="button" class="recover-link" onclick={onGoInstall} disabled={submitting}>站点未安装？前往初始化</button>
      </div>
    </form>
  </section>
</main>

<style>
  h1 { margin: 0; max-width: 11ch; color: #f8fafc; font-size: clamp(2rem, 4.5vw, 3.4rem); line-height: 0.98; letter-spacing: -0.055em; }
  .configuration-label { margin: 0; color: #5eead4; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
  .recover-error-hint { color: #fbcfe8; }

  .recover-links { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .recover-link { padding: 4px 0; color: #7dd3fc; border: 0; background: transparent; text-decoration: underline; cursor: pointer; font-size: 0.8rem; }
  .recover-link:disabled { opacity: 0.6; cursor: not-allowed; }

  @media (max-width: 760px) {
    .recover-card { grid-template-columns: 1fr; }
    h1 { max-width: none; }
    .password-grid { grid-template-columns: 1fr; }
  }
</style>
