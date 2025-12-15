import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './MessageBubble.css'

type Props = {
  role: 'user' | 'assistant'
  text: string
  pending?: boolean
  file?: { name: string; size: number; type: string }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getFileIcon(type: string): string {
  if (type === 'application/pdf') return '📄'
  if (type.startsWith('image/')) return '🖼️'
  return '📝'
}

export default function MessageBubble({ role, text, pending, file }: Props) {
  const content = text || (pending ? '...' : '')

  return (
    <div className={`bubble ${role}`}>
      <div className="role">{role === 'user' ? 'You' : 'Assistant'}</div>
      
      {/* Show file attachment if present */}
      {file && (
        <div className="message-file-badge">
          <span className="file-icon">{getFileIcon(file.type)}</span>
          <div className="file-details">
            <span className="file-name">{file.name}</span>
            <span className="file-size">{formatFileSize(file.size)}</span>
          </div>
        </div>
      )}
      
      {role === 'assistant' ? (
        <ReactMarkdown
          className="text markdown"
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ node, ...props }) => (
              <a {...props} target="_blank" rel="noreferrer" />
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      ) : (
        <div className="text plain">{content}</div>
      )}
      {pending && <div className="typing">typing…</div>}
    </div>
  )
}

