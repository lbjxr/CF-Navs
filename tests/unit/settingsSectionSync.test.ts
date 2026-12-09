import { tick } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { createSettingsFormSync } from '../../src/components/settings/settingsSection'
import { cloneSettingsForm, emptySettingsForm } from '../../src/lib/settingsForm'

vi.mock('svelte', () => ({ tick: vi.fn() }))

describe('settings section draft notification', () => {
  it('reads and clones the latest form after tick before calling its section setter', async () => {
    let finishTick!: () => void
    vi.mocked(tick).mockReturnValueOnce(new Promise(resolve => { finishTick = resolve }))
    let form = cloneSettingsForm({ ...emptySettingsForm, site_title: 'Old draft' })
    const getForm = vi.fn(() => form)
    const setForm = vi.fn()
    const syncForm = createSettingsFormSync(getForm, setForm)
    const pending = syncForm()
    expect(getForm).not.toHaveBeenCalled()
    expect(setForm).not.toHaveBeenCalled()

    form = cloneSettingsForm({ ...emptySettingsForm, site_title: 'Latest draft' })
    finishTick()
    await pending

    expect(getForm).toHaveBeenCalledTimes(1)
    expect(setForm).toHaveBeenCalledExactlyOnceWith(form)
    const updated = setForm.mock.calls[0][0]
    expect(updated).not.toBe(form)
    expect(updated.backgrounds).not.toBe(form.backgrounds)
  })
})
