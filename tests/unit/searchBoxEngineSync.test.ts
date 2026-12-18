// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import SearchBox from '../../src/components/SearchBox.svelte'
import type { SearchEngineSetting } from '../../shared/types'

afterEach(cleanup)

function engineSetting(over: Partial<SearchEngineSetting> = {}): SearchEngineSetting {
  return {
    current: 'Google',
    engines: [
      { name: 'Google', icon: '', url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: '', url_template: 'https://www.bing.com/search?q={q}' },
    ],
    ...over,
  }
}

const engineButton = () => screen.getByRole('button', { name: /当前搜索引擎：/ })

describe('SearchBox 默认引擎同步（Issue #25）', () => {
  it('默认引擎从 Google 切到 Bing 后，常驻实例立即跟随新默认值', async () => {
    // 设置面板实时预览里的 SearchBox 常驻且菜单禁用，切换默认引擎必须直接生效
    const { rerender } = render(SearchBox, {
      props: { searchEngine: engineSetting(), preview: true },
    })
    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Google')

    await rerender({ searchEngine: engineSetting({ current: 'Bing' }), preview: true })

    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Bing')
  })

  it('手动点选引擎后，无关重渲染不覆盖该选择', async () => {
    const { rerender } = render(SearchBox, {
      props: { searchEngine: engineSetting(), preview: false },
    })
    await fireEvent.click(engineButton())
    await fireEvent.click(screen.getByRole('option', { name: /Bing/ }))
    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Bing')

    // 同一默认引擎下仅 engines 数组换新引用，用户选择应保持不变
    await rerender({ searchEngine: engineSetting(), preview: false })

    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Bing')
  })

  it('默认引擎变更后覆盖此前的用户手动选择', async () => {
    const { rerender } = render(SearchBox, {
      props: { searchEngine: engineSetting(), preview: false },
    })
    await fireEvent.click(engineButton())
    await fireEvent.click(screen.getByRole('option', { name: /Bing/ }))
    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Bing')

    // 管理员把默认引擎改成 Bing，再改回 Google：每次都应以新默认值为准
    await rerender({ searchEngine: engineSetting({ current: 'Bing' }), preview: false })
    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Bing')

    await rerender({ searchEngine: engineSetting({ current: 'Google' }), preview: false })
    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Google')
  })

  it('用户选中的引擎被移出列表后，回落到当前默认引擎', async () => {
    const { rerender } = render(SearchBox, {
      props: { searchEngine: engineSetting(), preview: false },
    })
    await fireEvent.click(engineButton())
    await fireEvent.click(screen.getByRole('option', { name: /Bing/ }))

    await rerender({
      searchEngine: engineSetting({ engines: [{ name: 'Google', icon: '', url_template: 'https://www.google.com/search?q={q}' }] }),
      preview: false,
    })

    expect(engineButton().getAttribute('aria-label')).toBe('当前搜索引擎：Google')
  })

  it('菜单图标即时开始加载，关闭重开时保留已加载图片', async () => {
    const setting = engineSetting({ engines: [
      { name: 'Google', icon: 'https://google.example/icon.svg', url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: 'https://bing.example/icon.svg', url_template: 'https://www.bing.com/search?q={q}' },
    ] })
    render(SearchBox, { props: { searchEngine: setting } })
    const currentImage = document.querySelector('.engine-current-icon img')
    expect(currentImage?.getAttribute('loading')).toBe('lazy')
    expect(currentImage?.getAttribute('src')).toBe('https://google.example/icon.svg')
    expect(document.querySelector('.engine-menu')).toBeNull()
    await fireEvent.click(engineButton())

    const listbox = screen.getByRole('listbox') as HTMLDivElement
    const images = [...listbox.querySelectorAll('img')]
    expect(images).toHaveLength(2)
    expect(images.every((image) => image.getAttribute('loading') === 'eager')).toBe(true)
    expect(images.every((image) => image.getAttribute('fetchpriority') === 'low')).toBe(true)
    expect(listbox.querySelectorAll('.search-engine-icon-fallback')).toHaveLength(2)

    const bingImage = images[1]
    Object.defineProperty(bingImage, 'naturalWidth', { configurable: true, value: 16 })
    await fireEvent.load(bingImage)
    expect(bingImage.classList.contains('is-loaded')).toBe(true)
    expect(bingImage.closest('.engine-menu-icon')?.querySelector('.search-engine-icon-fallback')).toBeNull()

    await fireEvent.click(engineButton())
    expect(listbox.hidden).toBe(true)
    expect(listbox.inert).toBe(true)
    await fireEvent.click(engineButton())

    expect(screen.getByRole('listbox')).toBe(listbox)
    expect(listbox.querySelectorAll('img')[1]).toBe(bingImage)
    expect(bingImage.classList.contains('is-loaded')).toBe(true)
  })

  it('图标加载失败时继续显示首字母，切换图标地址后恢复占位', async () => {
    const initial = engineSetting({ engines: [
      { name: 'Google', icon: 'https://google.example/old.svg', url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: 'https://bing.example/icon.svg', url_template: 'https://www.bing.com/search?q={q}' },
    ] })
    const { rerender } = render(SearchBox, { props: { searchEngine: initial } })
    await fireEvent.click(engineButton())
    const option = screen.getByRole('option', { name: /Google/ })
    const image = option.querySelector('img') as HTMLImageElement
    expect(option.querySelector('.search-engine-icon-fallback')?.textContent).toBe('G')
    await fireEvent.error(image)
    expect(option.querySelector('.search-engine-icon-fallback')?.textContent).toBe('G')

    await rerender({ searchEngine: engineSetting({ engines: [
      { name: 'Google', icon: 'https://google.example/icon.svg', url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: '', url_template: 'https://www.bing.com/search?q={q}' },
    ] }) })
    const updatedImage = screen.getByRole('option', { name: /Google/ }).querySelector('img')
    expect(updatedImage).not.toBe(image)
    expect(updatedImage?.closest('.engine-menu-icon')?.querySelector('.search-engine-icon-fallback')?.textContent).toBe('G')

    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 16 })
    await fireEvent.load(image)
    expect(updatedImage?.classList.contains('is-loaded')).toBe(false)
    expect(updatedImage?.closest('.engine-menu-icon')?.querySelector('.search-engine-icon-fallback')?.textContent).toBe('G')
  })

  it('签名图标地址保持直连，不切到同源缓存代理', async () => {
    const signedIcon = 'https://signed.example/icon.svg?x-amz-signature=secret'
    const setting = engineSetting({ engines: [
      { name: 'Google', icon: signedIcon, url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: '', url_template: 'https://www.bing.com/search?q={q}' },
    ] })
    render(SearchBox, { props: { searchEngine: setting, cacheSearchEngineIcons: true } })
    await fireEvent.click(engineButton())

    const image = screen.getByRole('option', { name: /Google/ }).querySelector('img')
    expect(image?.getAttribute('src')).toBe(signedIcon)
  })

  it('传输路径切换不会重试已经失败的图标', async () => {
    const setting = engineSetting({ engines: [
      { name: 'Google', icon: 'https://google.example/icon.svg', url_template: 'https://www.google.com/search?q={q}' },
      { name: 'Bing', icon: '', url_template: 'https://www.bing.com/search?q={q}' },
    ] })
    const { rerender } = render(SearchBox, { props: { searchEngine: setting, cacheSearchEngineIcons: false } })
    await fireEvent.click(engineButton())
    const image = screen.getByRole('option', { name: /Google/ }).querySelector('img') as HTMLImageElement
    await fireEvent.error(image)

    await rerender({ searchEngine: setting, cacheSearchEngineIcons: true })

    const option = screen.getByRole('option', { name: /Google/ })
    expect(option.querySelector('img')).toBeNull()
    expect(option.querySelector('.search-engine-icon-fallback')?.textContent).toBe('G')
  })
})
