// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/svelte'
import { isKeyboardEventFromOpenDialog, mountNativeModal } from '../../src/lib/nativeDialog'
import { installNativeDialogStub } from '../helpers/nativeDialog'

let nativeDialog: ReturnType<typeof installNativeDialogStub>
beforeEach(() => { nativeDialog = installNativeDialogStub() })
afterEach(() => {
  cleanup()
  nativeDialog.restore()
})

describe('原生模态焦点交接', () => {
  it('关闭时把焦点还给仍在页面中的触发元素', async () => {
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    expect(nativeDialog.showModal).toHaveBeenCalledWith()
    dialogControl.focus()
    expect(document.activeElement).toBe(dialogControl)
    modal.destroy()
    dialog.remove()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('优先还焦点给显式传入的来源控件', async () => {
    const active = document.createElement('button')
    const trigger = document.createElement('a')
    trigger.href = '#return'
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(active)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    active.focus()

    const modal = mountNativeModal(dialog, trigger)
    dialogControl.focus()
    expect(document.activeElement).toBe(dialogControl)
    modal.destroy()
    dialog.remove()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    active.remove()
  })

  it('焦点仍留在刚关闭的对话框内部时归还给来源控件', async () => {
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    expect(document.activeElement).toBe(dialogControl)
    modal.destroy()

    // Keep the closed node mounted until the delayed restoration runs. The stale
    // descendant focus must not look like a newer control taking focus.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(trigger)
    dialog.remove()
    trigger.remove()
  })

  it('不覆盖已由其他控件接管的焦点', async () => {
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    const nextControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    document.body.appendChild(nextControl)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    dialog.remove()
    nextControl.focus()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(nextControl)
    trigger.remove()
    nextControl.remove()
  })

  it('后打开的原生对话框保持焦点，不被旧对话框的回焦覆盖', async () => {
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    const nextDialog = document.createElement('dialog')
    const nextControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    nextDialog.appendChild(nextControl)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    document.body.appendChild(nextDialog)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    nextDialog.showModal()
    nextControl.focus()

    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(nextControl)
    nextDialog.close()
    dialog.remove()
    nextDialog.remove()
    trigger.remove()
  })

  it('忽略已隐藏且 inert 的下层指南，不阻断回焦', async () => {
    const trigger = document.createElement('button')
    const guideHost = document.createElement('div')
    guideHost.setAttribute('aria-hidden', 'true')
    guideHost.inert = true
    const guide = document.createElement('dialog')
    guide.setAttribute('open', '')
    const staleGuideControl = document.createElement('button')
    guide.appendChild(staleGuideControl)
    guideHost.appendChild(guide)
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(guideHost)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    staleGuideControl.focus()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(trigger)
    guideHost.remove()
    dialog.remove()
    trigger.remove()
  })

  it('仍可将焦点还给包含来源按钮的打开下层对话框', async () => {
    const parentDialog = document.createElement('dialog')
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    parentDialog.appendChild(trigger)
    dialog.appendChild(dialogControl)
    document.body.appendChild(parentDialog)
    document.body.appendChild(dialog)
    parentDialog.showModal()
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    dialog.remove()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(trigger)
    parentDialog.close()
    parentDialog.remove()
  })

  it('不把焦点还给已经隐藏或 inert 的来源控件', async () => {
    const wrapper = document.createElement('div')
    const trigger = document.createElement('button')
    wrapper.appendChild(trigger)
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    dialog.appendChild(dialogControl)
    document.body.appendChild(wrapper)
    document.body.appendChild(dialog)
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    wrapper.inert = true
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).not.toBe(trigger)
    wrapper.remove()
    dialog.remove()
  })

  it('保留可见的后续自定义模态对焦点的接管', async () => {
    const trigger = document.createElement('button')
    const dialog = document.createElement('dialog')
    const dialogControl = document.createElement('button')
    const nextModal = document.createElement('div')
    nextModal.setAttribute('role', 'dialog')
    nextModal.setAttribute('aria-modal', 'true')
    dialog.appendChild(dialogControl)
    document.body.appendChild(trigger)
    document.body.appendChild(dialog)
    const priorBodyTabIndex = document.body.getAttribute('tabindex')
    document.body.setAttribute('tabindex', '-1')
    trigger.focus()

    const modal = mountNativeModal(dialog)
    dialogControl.focus()
    modal.destroy()
    dialog.remove()
    document.body.appendChild(nextModal)
    document.body.focus()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    expect(document.activeElement).toBe(document.body)
    nextModal.remove()
    trigger.remove()
    if (priorBodyTabIndex === null) document.body.removeAttribute('tabindex')
    else document.body.setAttribute('tabindex', priorBodyTabIndex)
  })

  it('识别从仍打开的原生对话框冒泡的键盘事件', () => {
    const dialog = document.createElement('dialog')
    const control = document.createElement('button')
    dialog.appendChild(control)
    document.body.appendChild(dialog)
    dialog.showModal()

    let recognized = false
    control.addEventListener('keydown', (event) => {
      recognized = isKeyboardEventFromOpenDialog(event as KeyboardEvent)
    })
    control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(recognized).toBe(true)
    dialog.close()
    dialog.remove()
  })

  it('键盘事件在文档上触发时仍按当前原生模态焦点识别', () => {
    const dialog = document.createElement('dialog')
    const control = document.createElement('button')
    dialog.appendChild(control)
    document.body.appendChild(dialog)
    dialog.showModal()
    control.focus()

    let recognized = false
    document.addEventListener('keydown', (event) => {
      recognized = isKeyboardEventFromOpenDialog(event as KeyboardEvent)
    }, { once: true })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(recognized).toBe(true)
    dialog.close()
    dialog.remove()
  })
})
