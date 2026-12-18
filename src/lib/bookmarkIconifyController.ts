import type { IconifyCandidate } from '../../shared/types'
import { iconifyIcon, iconifyNameFromUrl, iconifyProxyIcon, normalizeIconifyName } from './icons'
import { getIconifySearchQuery } from './bookmarkFormIcons'

export const ICONIFY_SEARCH_DEBOUNCE_MS = 280
export const INVALID_ICONIFY_ICON_ERROR = '请输入有效的 Iconify 图标名或 icon-sets 链接，例如 mdi:home 或 https://icon-sets.iconify.design/mdi/home/'

export type BookmarkIconifySelectionState = {
  iconifyName: string
  iconifyUseConfirmed: boolean
  confirmedIconifyName: string
}

export type BookmarkIconifySearchState = ReturnType<typeof createBookmarkIconifySearchState>

export type BookmarkIconifyInputState = ReturnType<typeof deriveBookmarkIconifyInput>

export type BookmarkIconifySearchTask = {
  query: string
  requestId: number
  delayMs: number
}

export type BookmarkIconifySearchScheduleResult = ReturnType<typeof scheduleBookmarkIconifyCandidateSearch>

export type SelectBookmarkIconifyIconResult =
  | (BookmarkIconifySelectionState & {
      ok: true
      icon: string
      iconSource: 'iconify'
      iconifyUseConfirmed: true
    })
  | {
      ok: false
      error: string
    }

// 弹窗是单例、只切 open，所以重置时必须越过上一轮在途请求的编号。
// 保留默认 0 让首次搜索从 1 开始；传入上一轮编号时单调递增，旧响应永远不会匹配。
export function createBookmarkIconifySearchState(previousRequestId?: number) {
  return {
    candidates: [] as IconifyCandidate[],
    loading: false,
    error: '',
    requestId: previousRequestId === undefined ? 0 : previousRequestId + 1,
    lastQuery: '',
  }
}

export function initializeBookmarkIconifySelection(input: {
  mode: 'create' | 'edit'
  iconSource: string | null | undefined
  icon: string
}): BookmarkIconifySelectionState {
  const iconifyName = input.iconSource === 'iconify' ? iconifyNameFromUrl(input.icon) ?? '' : ''
  const iconifyUseConfirmed = input.mode === 'edit' && input.iconSource === 'iconify' && Boolean(iconifyName)

  return {
    iconifyName,
    iconifyUseConfirmed,
    confirmedIconifyName: iconifyUseConfirmed ? iconifyName : '',
  }
}

export function deriveBookmarkIconifyInput(iconifyName: string) {
  return {
    normalizedIconifyName: normalizeIconifyName(iconifyName),
    iconifySourceUrl: iconifyIcon(iconifyName),
    iconifyPreviewUrl: iconifyProxyIcon(iconifyName),
  }
}

export function isBookmarkIconifySelected(input: {
  iconifyUseConfirmed: boolean
  normalizedIconifyName: string
  confirmedIconifyName: string
}): boolean {
  return (
    input.iconifyUseConfirmed &&
    Boolean(input.normalizedIconifyName) &&
    input.confirmedIconifyName === input.normalizedIconifyName
  )
}

export function shouldResetBookmarkIconifyConfirmation(input: {
  iconifyUseConfirmed: boolean
  normalizedIconifyName: string
  confirmedIconifyName: string
}): boolean {
  return input.iconifyUseConfirmed && input.normalizedIconifyName !== input.confirmedIconifyName
}

export function scheduleBookmarkIconifyCandidateSearch(
  state: BookmarkIconifySearchState,
  input: { enabled: boolean; value: string },
) {
  const query = input.enabled ? getIconifySearchQuery(input.value) : ''
  if (query === state.lastQuery) {
    return {
      state,
      changed: false,
      task: null,
    }
  }

  const nextRequestId = state.requestId + 1
  if (!query) {
    return {
      state: {
        candidates: [],
        loading: false,
        error: '',
        requestId: nextRequestId,
        lastQuery: query,
      },
      changed: true,
      task: null,
    }
  }

  return {
    state: {
      ...state,
      loading: true,
      error: '',
      requestId: nextRequestId,
      lastQuery: query,
    },
    changed: true,
    task: {
      query,
      requestId: nextRequestId,
      delayMs: ICONIFY_SEARCH_DEBOUNCE_MS,
    } satisfies BookmarkIconifySearchTask,
  }
}

export function resolveBookmarkIconifySearchSuccess(
  state: BookmarkIconifySearchState,
  input: { requestId: number; candidates: IconifyCandidate[] },
): BookmarkIconifySearchState {
  if (input.requestId !== state.requestId) return state

  return {
    ...state,
    candidates: input.candidates,
    loading: false,
    error: '',
  }
}

export function resolveBookmarkIconifySearchError(
  state: BookmarkIconifySearchState,
  input: { requestId: number; error: string },
): BookmarkIconifySearchState {
  if (input.requestId !== state.requestId) return state

  return {
    ...state,
    candidates: [],
    loading: false,
    error: input.error,
  }
}

export function selectBookmarkIconifyIcon(value: string): SelectBookmarkIconifyIconResult {
  const normalizedIconifyName = normalizeIconifyName(value)
  const icon = iconifyIcon(value)
  if (!icon || !normalizedIconifyName) {
    return {
      ok: false,
      error: INVALID_ICONIFY_ICON_ERROR,
    }
  }

  return {
    ok: true,
    icon,
    iconSource: 'iconify',
    iconifyName: normalizedIconifyName,
    iconifyUseConfirmed: true,
    confirmedIconifyName: normalizedIconifyName,
  }
}

export function selectBookmarkIconifySearchCandidate(
  candidate: IconifyCandidate,
): Omit<Extract<SelectBookmarkIconifyIconResult, { ok: true }>, 'ok'> {
  return {
    icon: candidate.url,
    iconSource: 'iconify',
    iconifyName: candidate.name,
    iconifyUseConfirmed: true,
    confirmedIconifyName: candidate.name,
  }
}
