import type { FormEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Lottie from 'lottie-react'
import calendarAnim from '../assets/calendarr.json'
import emailAnim from '../assets/email.json'
import dashboardAnim from '../assets/dashboard.json'
import imperionLogo from '../assets/Imperion Logo1.png'
import { streamChat, routeToTool, clearDocument, type ChatMessage, type FileData } from '../services/chatClient'
import { fetchConnectionStatus, startGoogleConnectPopup } from '../services/calendarClient'
import MessageBubble from '../components/MessageBubble'
import './ChatPage.css'

type Role = 'user' | 'assistant'

type Message = {
  id: string
  role: Role
  text: string
  pending?: boolean
  file?: { name: string; size: number; type: string }  // Attached file info
}

type UploadedFile = {
  name: string
  type: string
  size: number
  data: string  // base64
}

const uid = () => crypto.randomUUID()

// Loading Spinner Component
const GrokSpinner = () => (
  <svg className="animate-spin" style={{ width: 24, height: 24 }} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <g color="currentColor">
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" opacity="0.2" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(45 12 12)" opacity="0.4" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(90 12 12)" opacity="0.6" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(135 12 12)" opacity="0.8" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(180 12 12)" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(225 12 12)" opacity="0.8" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(270 12 12)" opacity="0.6" />
      <rect x="11" y="1" width="2" height="6" rx="1" fill="currentColor" transform="rotate(315 12 12)" opacity="0.4" />
    </g>
  </svg>
)

// Date formatting helpers
function formatDate(isoString: string) {
  const d = new Date(isoString)
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

function formatTime(isoString: string) {
  return new Date(isoString).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function formatDateTime(isoString: string) {
  const d = new Date(isoString)
  return d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function formatEmailDate(dateStr: string) {
  const d = new Date(dateStr)
  const now = new Date()
  const isToday = d.toDateString() === now.toDateString()
  if (isToday) return formatTime(dateStr)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// Extract name from "Name <email>" format
function extractName(from: string) {
  const match = from.match(/^([^<]+)/)
  return match ? match[1].trim() : from
}

// Group emails by thread for cleaner display
function groupEmailsByThread(emails: any[]) {
  const threadMap = new Map<string, { subject: string; messages: any[] }>()
  
  for (const email of emails) {
    const threadId = email.threadId || email.id
    // Normalize subject (remove RE:, FW:, etc.)
    const rawSubject = email.subject || '(no subject)'
    const normalizedSubject = rawSubject.replace(/^(RE:|FW:|Fwd:|Re:)\s*/gi, '').trim() || '(no subject)'
    
    if (!threadMap.has(threadId)) {
      threadMap.set(threadId, { subject: normalizedSubject, messages: [] })
    }
    threadMap.get(threadId)!.messages.push(email)
  }
  
  return Array.from(threadMap.values())
}

// Format tool responses naturally
function formatToolResponse(result: any): string {
  if (!result || !result.status) return 'Done.'
  
  // Calendar responses
  if (result.status === 'summary') {
    const events = result.events || []
    const dateStr = result.start ? formatDate(result.start) : 'that period'
    
    if (events.length === 0) {
      return `Looks like you're completely free on **${dateStr}**! 🎉\n\nWant me to schedule something, or would you prefer to keep it open?`
    }
    
    if (events.length === 1) {
      const ev = events[0]
      const time = formatTime(ev.start?.dateTime || ev.start?.date)
      return `You have one thing on **${dateStr}**:\n\n• **${ev.summary || 'Untitled'}** at ${time}\n\nOther than that, you're free. Need me to schedule anything else?`
    }
    
    const eventList = events.slice(0, 8).map((ev: any) => {
      const start = ev.start?.dateTime || ev.start?.date || ''
      const time = start ? formatTime(start) : 'All day'
      return `• **${ev.summary || 'Untitled'}** — ${time}`
    }).join('\n')
    
    const suffix = events.length > 8 ? `\n\n...and ${events.length - 8} more` : ''
    return `Here's what you have on **${dateStr}**:\n\n${eventList}${suffix}\n\nLet me know if you'd like to reschedule anything or add a new event.`
  }
  
  if (result.status === 'created') {
    const start = result.event?.start?.dateTime || result.start
    const dateStr = start ? formatDate(start) : ''
    const timeStr = start ? formatTime(start) : ''
    const title = result.event?.summary || 'New meeting'
    
    // Check for attendees
    const attendees = result.event?.attendees || []
    const attendeeStr = attendees.length > 0 
      ? `\n👥 Invited: ${attendees.map((a: any) => a.email).join(', ')}`
      : ''
    
    // Check for Meet link
    const meetLink = result.event?.conferenceData?.entryPoints?.find((e: any) => e.entryPointType === 'video')?.uri
    const meetStr = meetLink ? `\n🎥 [Join Google Meet](${meetLink})` : ''
    
    return `Done! I've added **"${title}"** to your calendar.\n\n📅 ${dateStr} at ${timeStr}${attendeeStr}${meetStr}\n\nAnything else you need?`
  }
  
  if (result.status === 'updated') {
    const title = result.event?.summary || 'The event'
    const changes = result.changes || []
    
    let changeDescription = ''
    if (changes.includes('attendees')) {
      const attendees = (result.event?.attendees || []).map((a: any) => a.email || a.displayName).join(', ')
      changeDescription = `\n\n👥 **Attendees:** ${attendees || 'None'}`
    }
    if (changes.includes('summary')) {
      changeDescription += `\n\n📝 **New title:** ${result.event?.summary}`
    }
    if (changes.includes('start') || changes.includes('end')) {
      const start = result.event?.start?.dateTime
      if (start) {
        changeDescription += `\n\n📅 **New time:** ${formatDateTime(start)}`
      }
    }
    if (changes.includes('location')) {
      changeDescription += `\n\n📍 **Location:** ${result.event?.location}`
    }
    
    return `✅ Updated **"${title}"**!${changeDescription}\n\nAnything else?`
  }
  
  if (result.status === 'deleted') {
    const title = result.event?.summary || 'The event'
    return `🗑️ Done! I've cancelled **"${title}"** and notified any attendees.\n\nNeed anything else?`
  }
  
  if (result.status === 'confirm_delete') {
    return result.message
  }
  
  if (result.status === 'conflict') {
    const sug = (result.suggestions || []).slice(0, 3).map((s: any) => `• ${formatDateTime(s.start)}`).join('\n')
    return `That time's already booked. Here are some open slots:\n\n${sug || 'No alternatives found.'}\n\nWant me to grab one of these instead?`
  }
  
  if (result.status === 'available') {
    const dateStr = result.start ? formatDate(result.start) : ''
    const timeStr = result.start ? formatTime(result.start) : ''
    return `Yes, **${dateStr} at ${timeStr}** is open! ✓\n\nShould I go ahead and book it${result.title ? ` as "${result.title}"` : ''}?`
  }
  
  if (result.status === 'busy') {
    const sug = (result.suggestions || []).slice(0, 3).map((s: any) => `• ${formatDateTime(s.start)}`).join('\n')
    return `Unfortunately that slot is taken.\n\nHow about one of these instead?\n\n${sug || 'No alternatives available.'}`
  }
  
  if (result.status === 'query_result') {
    return result.message
  }
  
  // Gmail responses
  if (result.status === 'email_summary') {
    const emails = result.emails || []
    if (emails.length === 0) {
      return "Your inbox is empty — nothing new to report! 📭"
    }
    
    // Group by thread/subject
    const grouped = groupEmailsByThread(emails)
    const list = grouped.slice(0, 6).map((thread: any) => {
      const subject = thread.subject || '(no subject)'
      const messages = thread.messages.map((m: any) => {
        const name = extractName(m.from)
        const dateStr = formatEmailDate(m.date)
        return `  └ **${name}** (${dateStr}): _${m.snippet?.slice(0, 100)}..._`
      }).join('\n')
      return `📧 **${subject}**\n${messages}`
    }).join('\n\n')
    
    return `Here's what's in your inbox:\n\n${list}\n\nSay "**show me the [subject]**" to read the full thread, or I can draft a reply.`
  }
  
  if (result.status === 'email_search') {
    const emails = result.emails || []
    const query = result.searchQuery || 'your search'
    if (emails.length === 0) {
      return `I couldn't find any emails matching "${query}". Try a different name or keyword?`
    }
    
    // Group by thread/subject
    const grouped = groupEmailsByThread(emails)
    const list = grouped.slice(0, 5).map((thread: any) => {
      const subject = thread.subject || '(no subject)'
      const messages = thread.messages.map((m: any) => {
        const name = extractName(m.from)
        const dateStr = formatEmailDate(m.date)
        return `  └ **${name}** (${dateStr}): _${m.snippet?.slice(0, 100)}..._`
      }).join('\n')
      return `📧 **${subject}**\n${messages}`
    }).join('\n\n')
    
    const threadCount = grouped.length
    const plural = threadCount === 1 ? 'conversation' : 'conversations'
    return `Found ${threadCount} ${plural} with **${query}**:\n\n${list}\n\nSay "**show me the full message**" or "**read the first one**" to see details.`
  }
  
  if (result.status === 'email_read') {
    const e = result.email
    if (!e) return "I couldn't find that email."
    const name = extractName(e.from)
    const body = e.body || e.snippet || ''
    // Clean up the body text
    const cleanBody = body.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return `📧 **${e.subject || '(no subject)'}**\n\n**From:** ${name}\n**Date:** ${formatEmailDate(e.date)}\n\n---\n\n${cleanBody}\n\n---\n\nWant me to draft a reply?`
  }
  
  if (result.status === 'email_thread') {
    const thread = result.thread || []
    const subject = result.subject || '(no subject)'
    if (thread.length === 0) return "I couldn't find that email thread."
    
    // Format each message in the thread (already sorted chronologically)
    const messages = thread.map((msg: any, idx: number) => {
      const name = extractName(msg.from)
      const d = new Date(msg.date)
      const dateStr = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      
      // Clean up body
      let body = (msg.body || msg.snippet || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
      // Remove excessive signatures/quoted text for cleaner display
      const sigIndex = body.indexOf('\n-- \n')
      if (sigIndex > 100) body = body.slice(0, sigIndex) + '\n\n_[signature removed]_'
      
      return `### ${idx + 1}. ${name}\n📅 ${dateStr} at ${timeStr}\n\n${body}`
    }).join('\n\n---\n\n')
    
    const plural = thread.length === 1 ? 'message' : 'messages'
    return `📧 **${subject}**\n_Full thread: ${thread.length} ${plural}_\n\n---\n\n${messages}\n\n---\n\nWant me to draft a reply?`
  }
  
  // Document responses
  if (result.status === 'document_response') {
    return result.message || 'I analyzed the document.'
  }
  
  if (result.status === 'document_error') {
    return result.message || 'I had trouble analyzing the document. Please try again.'
  }
  
  // LLM-generated response (ChatGPT-like)
  if (result.status === 'llm_response') {
    return result.message || 'I processed your request.'
  }
  
  if (result.status === 'draft_created') {
    return `✅ Draft created!\n\n**To:** ${result.to}\n**Subject:** ${result.subject}\n\n${result.body}\n\n---\n\nI've saved this as a draft in Gmail. You can review and send it from there.`
  }
  
  // Clarification needed
  if (result.status === 'clarify') {
    return result.message || "Could you tell me a bit more about what you'd like to do?"
  }
  
  // Tool not connected
  if (result.status === 'tool_not_connected') {
    return result.message || `To do that, you'll need to connect the app first. Click the + button below.`
  }
  
  // Generic
  if (result.status === 'need_info') {
    return result.message || "I need a bit more info — could you clarify?"
  }
  
  return result.message || 'Done.'
}

function ChatPage() {
  const navigate = useNavigate()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [isLoading, setIsLoading] = useState(false)  // For tool routing (non-streaming)
  const [showActions, setShowActions] = useState(false)
  const [connectedTools, setConnectedTools] = useState<string[]>([])
  const [isConnecting, setIsConnecting] = useState(false)
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null)
  const [fileSentToBackend, setFileSentToBackend] = useState(false)
  
  // Track if there's an active document in the backend session
  // This persists even after the file badge is moved to the chat
  const hasActiveDocument = fileSentToBackend || !!uploadedFile
  const eventRef = useRef<ReturnType<typeof streamChat> | null>(null)
  const threadRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const isConnected = connectedTools.length > 0
  const hasCalendar = connectedTools.includes('calendar')
  const hasGmail = connectedTools.includes('gmail')

  const appendMessage = (msg: Message) => {
    setMessages((prev) => [...prev, msg])
  }

  const updateAssistantMessage = (textChunk: string) => {
    setMessages((prev) => {
      const next = [...prev]
      const last = next[next.length - 1]
      if (!last || last.role !== 'assistant') {
        next.push({ id: uid(), role: 'assistant', text: textChunk, pending: true })
      } else {
        next[next.length - 1] = { ...last, text: last.text + textChunk }
      }
      return next
    })
  }

  const stopStream = () => {
    eventRef.current?.close()
    eventRef.current = null
    setIsStreaming(false)
    setMessages((prev) =>
      prev.map((m, idx) =>
        idx === prev.length - 1 && m.role === 'assistant' ? { ...m, pending: false } : m,
      ),
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isStreaming) return

    const userText = input.trim()
    setInput('')
    closeActions()

    // Prepare file data if we have an uploaded file that hasn't been sent yet
    let fileToSend: FileData | null = null
    let fileForMessage: { name: string; size: number; type: string } | undefined = undefined
    
    if (uploadedFile && !fileSentToBackend) {
      fileToSend = {
        name: uploadedFile.name,
        mimeType: uploadedFile.type,
        data: uploadedFile.data,
        size: uploadedFile.size,
      }
      fileForMessage = {
        name: uploadedFile.name,
        size: uploadedFile.size,
        type: uploadedFile.type,
      }
      console.log('[chat] will send file:', fileToSend.name)
    }
    
    // Add user message with file info if applicable
    appendMessage({ id: uid(), role: 'user', text: userText, file: fileForMessage })

    // Clear file from composer IMMEDIATELY (it's now in the message)
    if (fileToSend) {
      setUploadedFile(null)
    }

    // Build history for context
    const history: ChatMessage[] = messages.map(m => ({ role: m.role, text: m.text }))

    // Route through unified router if we have:
    // - Connected tools (calendar, gmail)
    // - Active document in session (uploaded this session)
    const shouldUseRouter = isConnected || hasActiveDocument
    
    if (shouldUseRouter) {
      console.log('[chat] routing to tools. connected:', connectedTools, 'hasActiveDocument:', hasActiveDocument, 'sendingFile:', !!fileToSend)
      setIsLoading(true)
      try {
        const result = await routeToTool(userText, history, fileToSend)
        console.log('[chat] tool router result:', result)
        setIsLoading(false)
        
        // Mark file as sent to backend (for follow-up context)
        if (fileToSend) {
          setFileSentToBackend(true)
        }
        
        // If router says use chat, fall through to streaming
        // This happens when the question is unrelated to any connected tool
        if (result.status === 'chat' || result.status === 'no_tools') {
          console.log('[chat] router decided: general chat')
          // Fall through to streaming below
        } else {
          // Tool handled the request (document, calendar, gmail)
          appendMessage({
            id: uid(),
            role: 'assistant',
            text: formatToolResponse(result),
          })
          return
        }
      } catch (err) {
        console.error('[chat] tool router error:', err)
        setIsLoading(false)
        // Fall through to regular chat on error
      }
    }

    // Default: stream from LLM
    setIsStreaming(true)
    const closer = streamChat({
      message: userText,
      onText: (chunk) => updateAssistantMessage(chunk),
      onDone: () => stopStream(),
      onError: () => stopStream(),
    })
    eventRef.current = closer
  }

  const handleClear = async () => {
    stopStream()
    setMessages([])
    
    // Also clear any active document
    if (hasActiveDocument) {
      setUploadedFile(null)
      setFileSentToBackend(false)
      await clearDocument()
    }
  }

  const toggleActions = () => setShowActions((v) => !v)
  const closeActions = () => setShowActions(false)

  // File upload handlers
  const handleFileSelect = () => {
    fileInputRef.current?.click()
    closeActions()
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Validate file type
    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'text/plain']
    if (!allowedTypes.includes(file.type)) {
      alert('Please upload a PDF, image (PNG/JPG/WebP), or text file.')
      return
    }

    // Validate file size (max 20MB)
    if (file.size > 20 * 1024 * 1024) {
      alert('File is too large. Maximum size is 20MB.')
      return
    }

    // Convert to base64
    const reader = new FileReader()
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1] // Remove data:...;base64, prefix
      setUploadedFile({
        name: file.name,
        type: file.type,
        size: file.size,
        data: base64,
      })
      setFileSentToBackend(false) // Reset sent state for new file
    }
    reader.readAsDataURL(file)

    // Clear input so same file can be selected again
    e.target.value = ''
  }

  const removeFile = async () => {
    setUploadedFile(null)
    setFileSentToBackend(false)
    
    // Also clear from backend session
    await clearDocument()
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const refreshConnectionStatus = async () => {
    try {
      const status = await fetchConnectionStatus()
      setConnectedTools(status.tools || [])
      return status.connected
    } catch {
      setConnectedTools([])
      return false
    }
  }

  useEffect(() => {
    refreshConnectionStatus().then(connected => {
      console.log('[chat] initial connection status:', connected)
    })
  }, [])

  const handleConnect = async () => {
    setIsConnecting(true)
    closeActions()
    const popup = startGoogleConnectPopup()
    const poll = setInterval(async () => {
      await refreshConnectionStatus()
      const closed = !popup || popup.closed
      if (closed) {
        clearInterval(poll)
        setIsConnecting(false)
      }
    }, 1000)
  }

  useEffect(() => {
    if (!threadRef.current) return
    threadRef.current.scrollTop = threadRef.current.scrollHeight
  }, [messages])

  return (
    <div className="page">
      <header className="header">
        <div className="header-left">
          <div className="title">
            <img src={imperionLogo} alt="Imperion" className="logo" />
            Imperion
          </div>
          {isConnected && (
            <>
              <span className="connected-label">Connected</span>
              <div className="connected-badges">
                {hasCalendar && <span className="tool-chip"><Lottie animationData={calendarAnim} loop style={{ width: 35, height: 35 }} /> Calendar</span>}
                {hasGmail && <span className="tool-chip"><Lottie animationData={emailAnim} loop style={{ width: 35, height: 35 }} /> Gmail</span>}
              </div>
            </>
          )}
        </div>
        <div className="actions">
          <button className="ghost" onClick={() => navigate('/dashboard')}>
            <Lottie animationData={dashboardAnim} loop style={{ width: 22, height: 22, display: 'inline-block', verticalAlign: 'middle', marginRight: 4 }} />
            Dashboard
          </button>
          <button className="ghost" onClick={handleClear} disabled={messages.length === 0 && !hasActiveDocument}>
            Clear
          </button>
        </div>
      </header>

      <main className="chat">
        <div className="thread" ref={threadRef}>
          {messages.map((m) => (
            <MessageBubble key={m.id} role={m.role} text={m.text} pending={m.pending} file={m.file} />
          ))}
          
          {/* Loading indicator while waiting for response */}
          {(isLoading || (isStreaming && (messages.length === 0 || messages[messages.length - 1]?.role !== 'assistant'))) && (
            <div className="loading-bubble">
              <GrokSpinner />
            </div>
          )}
          
          {messages.length === 0 && !isLoading && (
            <div className="empty">
              {isConnected 
                ? "Ask me about your calendar, emails, or upload a document to analyze!"
                : "Ask anything to start. Upload files or connect Google for more features."}
            </div>
          )}
        </div>
      </main>

      <div className="composer-wrapper" onClick={closeActions}>
        <form className="composer" onSubmit={handleSubmit}>
          {/* File Badge */}
          {uploadedFile && (
            <div className="file-badge-container">
              <div className="file-badge">
                <span className="file-icon">
                  {uploadedFile.type === 'application/pdf' ? '📄' : 
                   uploadedFile.type.startsWith('image/') ? '🖼️' : '📝'}
                </span>
                <div className="file-info">
                  <span className="file-name">{uploadedFile.name}</span>
                  <span className="file-size">{formatFileSize(uploadedFile.size)}</span>
                </div>
                <button 
                  type="button" 
                  className="file-remove" 
                  onClick={removeFile}
                  aria-label="Remove file"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          {/* Text Area */}
          <div className="composer-input-area">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSubmit(e as unknown as FormEvent)
                }
              }}
              placeholder={uploadedFile 
                ? `Ask about ${uploadedFile.name}...` 
                : isConnected 
                  ? "Ask about calendar, emails, or upload a file..." 
                  : "Ask anything or upload a file..."}
              disabled={isStreaming}
              rows={1}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement
                target.style.height = 'auto'
                const newHeight = Math.min(target.scrollHeight, 168)
                target.style.height = newHeight + 'px'
              }}
            />
          </div>

          {/* Divider */}
          <div className="composer-divider" />

          {/* Buttons Row */}
          <div className="composer-buttons">
            <div className="composer-left">
              <button
                type="button"
                className="composer-icon-btn"
                aria-label="Add apps"
                onClick={(e) => {
                  e.stopPropagation()
                  toggleActions()
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>
              {/* Hidden file input */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
              />
              
              {showActions && (
                <div className="action-menu" onClick={(e) => e.stopPropagation()}>
                  {/* File Upload Option */}
                  <div className="action-item" onClick={handleFileSelect}>
                    <span className="action-icon attachment" aria-hidden>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
                      </svg>
                    </span>
                    <span className="action-label">Add Files</span>
                  </div>

                  {/* Divider */}
                  <div className="action-divider" />

                  {/* Google Connect Option */}
                  <div className="action-item" onClick={handleConnect}>
                    <span className="action-icon google" aria-hidden />
                    <span className="action-label">
                      {isConnecting ? 'Connecting…' : isConnected ? 'Google (connected)' : 'Connect Google'}
                    </span>
                    {isConnected && <span className="action-check">✓</span>}
                  </div>
                </div>
              )}
            </div>

            <button type="submit" className="composer-send-btn" disabled={!input.trim() || isStreaming}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        </form>

        <p className="composer-disclaimer">LLM Chat may produce inaccurate information.</p>
      </div>
    </div>
  )
}

export default ChatPage
