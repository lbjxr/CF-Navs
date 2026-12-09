import type { IconifyCandidate } from '../../shared/types'
import { getErrorMessage, type iconifyApi } from './api'
import {
  createBookmarkIconifySearchState,
  deriveBookmarkIconifyInput,
  initializeBookmarkIconifySelection,
  isBookmarkIconifySelected,
  resolveBookmarkIconifySearchError,
  resolveBookmarkIconifySearchSuccess,
  scheduleBookmarkIconifyCandidateSearch,
  selectBookmarkIconifyIcon,
  selectBookmarkIconifySearchCandidate,
  shouldResetBookmarkIconifyConfirmation,
  type BookmarkIconifySearchState,
  type BookmarkIconifySelectionState,
} from './bookmarkIconifyController'

function deriveSnapshot(selection: BookmarkIconifySelectionState, search: BookmarkIconifySearchState) {
  const input = deriveBookmarkIconifyInput(selection.iconifyName)
  return {
    iconifyName: selection.iconifyName,
    input,
    props: {
      iconifyPreviewUrl: input.iconifyPreviewUrl,
      iconifySelected: isBookmarkIconifySelected({
        ...selection,
        normalizedIconifyName: input.normalizedIconifyName,
      }),
      iconifyUseConfirmed: selection.iconifyUseConfirmed,
      confirmedIconifyName: selection.confirmedIconifyName,
      iconifySearchCandidates: search.candidates,
      iconifySearchLoading: search.loading,
      iconifySearchError: search.error,
    },
  }
}

// Each modal owns one session; form fields and form errors remain with the modal.
export function createIconifyEditSession(deps: {
  search: typeof iconifyApi.search
  onChange: (snapshot: ReturnType<typeof deriveSnapshot>) => void
}) {
  let selection = initializeBookmarkIconifySelection({ mode: 'create', iconSource: '', icon: '' })
  let search = createBookmarkIconifySearchState()
  let timer: ReturnType<typeof setTimeout> | null = null
  let activeRequest: AbortController | null = null
  let disposed = false
  const getSnapshot = () => deriveSnapshot(selection, search)
  const emit = () => {
    const normalizedIconifyName = deriveBookmarkIconifyInput(selection.iconifyName).normalizedIconifyName
    if (shouldResetBookmarkIconifyConfirmation({ ...selection, normalizedIconifyName })) {
      selection.iconifyUseConfirmed = false
    }
    if (!disposed) deps.onChange(getSnapshot())
  }

  function cancelSearch() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    activeRequest?.abort()
    activeRequest = null
  }

  function publishSearch(next: BookmarkIconifySearchState) {
    if (next === search) return
    search = next
    emit()
  }

  async function load(query: string, requestId: number) {
    const controller = new AbortController()
    activeRequest = controller
    try {
      const result = await deps.search(query, controller.signal)
      publishSearch(resolveBookmarkIconifySearchSuccess(search, {
        requestId,
        candidates: result.candidates,
      }))
    } catch (error) {
      if (controller.signal.aborted) return
      publishSearch(resolveBookmarkIconifySearchError(search, {
        requestId,
        error: getErrorMessage(error),
      }))
    } finally {
      if (activeRequest === controller) activeRequest = null
    }
  }

  return {
    getSnapshot,
    cancelSearch,

    reset(input: Parameters<typeof initializeBookmarkIconifySelection>[0]) {
      selection = initializeBookmarkIconifySelection(input)
      // Advance across resets; the caller explicitly chooses when to cancel pending work.
      search = createBookmarkIconifySearchState(search.requestId)
      emit()
    },

    setSelection(input: { name: string; confirmed?: boolean }) {
      selection = {
        iconifyName: input.name,
        iconifyUseConfirmed: Boolean(input.confirmed),
        confirmedIconifyName: input.confirmed ? input.name : '',
      }
      emit()
    },

    setName(value: string) {
      selection = { ...selection, iconifyName: value }
      emit()
    },

    resetSearch() {
      search = createBookmarkIconifySearchState(search.requestId)
      cancelSearch()
      emit()
    },

    schedule(enabled: boolean, value: string) {
      const result = scheduleBookmarkIconifyCandidateSearch(search, { enabled, value })
      if (!result.changed) return
      cancelSearch()
      publishSearch(result.state)
      if (!result.task) return
      const { query, requestId, delayMs } = result.task
      timer = setTimeout(() => {
        void load(query, requestId)
      }, delayMs)
    },

    select(candidate?: IconifyCandidate) {
      const result = candidate
        ? { ok: true as const, ...selectBookmarkIconifySearchCandidate(candidate) }
        : selectBookmarkIconifyIcon(selection.iconifyName)
      if (result.ok) {
        selection = { ...result }
        emit()
      }
      return result
    },

    dispose() {
      disposed = true
      cancelSearch()
    },
  }
}
