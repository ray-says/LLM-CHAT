type StreamHandlers = {
  message: string
  onText: (chunk: string) => void
  onDone?: () => void
  onError?: (err?: unknown) => void
}

/**
 * Starts an SSE stream to the backend. Returns a disposer that closes the stream.
 */
export function streamChat({ message, onText, onDone, onError }: StreamHandlers) {
  const url = `/api/chat/stream?message=${encodeURIComponent(message)}`
  const es = new EventSource(url)

  es.onmessage = (evt) => {
    try {
      const payload = JSON.parse(evt.data)
      if (payload.text) onText(payload.text)
      if (payload.done) {
        onDone?.()
      }
      if (payload.error) {
        onError?.(payload.error)
      }
    } catch (err) {
      console.error('stream parse error', err)
      onError?.(err)
    }
  }

  es.onerror = (err) => {
    onError?.(err)
  }

  return {
    close: () => es.close(),
  }
}

export type ChatMessage = { role: 'user' | 'assistant'; text: string }

export type FileData = {
  name: string
  mimeType: string
  data: string  // base64
  size: number
}

/**
 * Unified tool router - handles calendar, gmail, document, and decides if chat is needed
 */
export async function routeToTool(
  message: string, 
  history: ChatMessage[] = [], 
  file?: FileData | null
) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const recentHistory = history.slice(-10)
  
  const body: Record<string, unknown> = { 
    message, 
    timezone, 
    history: recentHistory 
  }
  
  // Include file only if provided (first message with file)
  if (file) {
    body.file = {
      name: file.name,
      mimeType: file.mimeType,
      data: file.data,
      size: file.size,
    }
    console.log('[chatClient] sending file:', file.name, `${(file.size / 1024).toFixed(1)} KB`)
  }
  
  const res = await fetch('/api/tools', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error('tool_route_failed')
  return res.json()
}

/**
 * Clear the active document from the backend session
 * Called when user removes the file badge
 */
export async function clearDocument(): Promise<void> {
  try {
    const res = await fetch('/api/tools/document', {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!res.ok) {
      console.warn('[chatClient] failed to clear document from backend')
    } else {
      console.log('[chatClient] document cleared from backend')
    }
  } catch (err) {
    console.error('[chatClient] error clearing document:', err)
  }
}

