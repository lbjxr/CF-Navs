import { tick } from 'svelte'
import { cloneSettingsForm, type SettingsFormModel } from '../../lib/settingsForm'

/** SettingsPanel 持有草稿；分区在输入更新后通过自己的 bindable setter 通知父组件。 */
export interface SettingsSectionProps {
  form: SettingsFormModel
  saving?: boolean
}

export function createSettingsFormSync(
  getForm: () => SettingsFormModel,
  setForm: (form: SettingsFormModel) => void,
): () => Promise<void> {
  return async () => {
    await tick()
    setForm(cloneSettingsForm(getForm()))
  }
}
