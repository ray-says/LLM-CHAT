# Imperion AI - LLM-Powered Chat with Tool Integration

An intelligent chatbot that integrates with Google Calendar, Gmail, and supports document Q&A, built with a unified LLM router for seamless tool orchestration.

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- Google Cloud Console project with Calendar and Gmail APIs enabled
- Gemini API key

### Environment Setup

Create `.env` in the `backend/` folder:

```env
GEMINI_API_KEY=your_gemini_api_key
GOOGLE_CLIENT_ID=your_google_oauth_client_id
GOOGLE_CLIENT_SECRET=your_google_oauth_client_secret
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback
```

### Installation & Running

```bash
# Install backend dependencies
cd backend
npm install

# Start backend server (port 3000)
npm run dev

# In a new terminal - Install frontend dependencies
cd frontend
npm install

# Start frontend dev server (port 5173)
npm run dev
```

Open http://localhost:5173/chat in your browser.

---

## 📁 Project Structure

```
├── backend/
│   ├── server.js                 # Express server entry point
│   ├── config/
│   │   ├── gemini.js             # Gemini AI client configuration
│   │   └── googleOAuth.js        # Google OAuth2 setup
│   ├── routes/
│   │   ├── authRoutes.js         # Google OAuth authentication
│   │   ├── calendarRoutes.js     # Calendar API endpoints
│   │   ├── chatRoutes.js         # Chat streaming endpoint
│   │   ├── toolRouter.js         # ⭐ Unified LLM router (core)
│   │   └── evaluationRoutes.js   # Evaluation API endpoints
│   ├── services/
│   │   ├── calendarService.js    # Google Calendar API operations
│   │   ├── gmailService.js       # Gmail API operations
│   │   ├── documentService.js    # Document analysis with Gemini
│   │   ├── sessionStore.js       # In-memory session management
│   │   └── evaluationService.js  # Test case runner
│   ├── prompts/
│   │   ├── routerPrompt.js       # LLM router system prompt
│   │   ├── calendarSystem.js     # Calendar planner prompt
│   │   ├── gmailAssistant.js     # Gmail response/composer prompts
│   │   └── documentPrompt.js     # Document analysis prompt
│   └── data/
│       └── testCases.json        # 40 evaluation test cases
│
├── frontend/
│   ├── src/
│   │   ├── App.tsx               # React Router setup
│   │   ├── pages/
│   │   │   ├── ChatPage.tsx      # Main chat interface
│   │   │   ├── ChatPage.css      # Chat styling
│   │   │   ├── DashboardPage.tsx # Evaluation dashboard
│   │   │   └── DashboardPage.css # Dashboard styling
│   │   ├── components/
│   │   │   ├── MessageBubble.tsx # Chat message component
│   │   │   └── MessageBubble.css # Message styling
│   │   ├── services/
│   │   │   ├── chatClient.ts     # Chat API client
│   │   │   └── calendarClient.ts # Calendar/auth API client
│   │   └── assets/               # Lottie animations, logo
│   └── index.html
│
└── README.md
```

---

## 🧠 How It Works

### Unified Tool Router

The core innovation is the **LLM-powered router** (`backend/routes/toolRouter.js`) that intelligently routes user requests:

```
User Message → LLM Router → Tool Selection → Tool Execution → LLM Response
```

1. **Input**: User message + conversation history + connected tools
2. **Router**: Gemini LLM analyzes intent and selects appropriate tool
3. **Tools**: Calendar, Gmail, Document, or Chat
4. **Output**: Natural language response with action results

### Supported Tools

| Tool | Capabilities |
|------|-------------|
| **Calendar** | Schedule, check availability, summarize events, update, delete |
| **Gmail** | Search emails, read threads, draft replies, compose new emails |
| **Document** | Upload PDF/images, Q&A, summarize, extract information |
| **Chat** | General conversation (fallback) |

### Key Features

- **Conversational Scheduling**: Step-by-step meeting creation with clarifying questions
- **Context Awareness**: Uses last 10 messages for context-aware responses
- **Smart Conflict Resolution**: Suggests alternative times when conflicts exist
- **LLM-Composed Emails**: Professional email drafting with context
- **Multimodal Documents**: Supports PDF and image analysis via Gemini

---

## 📸 Screenshots

### Chat Interface
![Chat Page](screenshots/ChatPage.png)

### Evaluation Dashboard
![Dashboard Results](screenshots/Results.png)

### Loading State with Snake Game
![Dashboard Loading](screenshots/ResultsLoading.png)

---

## 📊 Evaluation System

### Router Accuracy Journey

Through iterative testing and prompt refinement, the LLM router accuracy improved significantly:

| Stage | Accuracy | Notes |
|-------|----------|-------|
| Initial | 73% | Basic routing with simple prompts |
| After prompt tuning | 84% | Added context awareness, examples |
| After edge case fixes | 96% | Handled ambiguous queries, follow-ups |
| **Final** | **100%** | Zero routing failures across all 40 test cases |

**Key improvements made:**
- Enhanced router prompt with explicit tool selection rules
- Added conversation history context (last 10 messages)
- Implemented clarification flow for ambiguous requests
- Added examples for each tool/intent combination
- Fixed edge cases: "that meeting", position references ("first one"), AM/PM detection

### Running Evaluation

1. Navigate to Dashboard: http://localhost:5173/dashboard
2. Click "Run Evaluation"
3. View results with charts and detailed breakdown
4. Play Snake 🐍 while tests run!

### Test Cases

40 comprehensive test cases across 4 categories:
- **Calendar** (10): Scheduling, availability, summaries, updates, deletes
- **Gmail** (13): Search, read, thread view, draft replies, compose
- **Document** (12): Summarize, Q&A, extract, analyze
- **Chat** (5): General knowledge questions

### Metrics Tracked

- **Overall Accuracy**: Percentage of correct tool selections
- **Category Accuracy**: Per-tool breakdown (Calendar, Gmail, Document, Chat)
- **Pass/Fail Distribution**: Visual pie chart
- **Average Latency**: Response time per test case

---

## 🔧 Technical Details

### Backend Stack
- **Express.js** - HTTP server
- **Google APIs** - Calendar & Gmail integration
- **Gemini 2.5 Flash** - LLM for routing and responses
- **In-memory sessions** - Token and context storage

### Frontend Stack
- **React 18** + TypeScript
- **React Router** - Navigation
- **Recharts** - Dashboard visualizations
- **Lottie** - Animated icons
- **CSS Modules** - Styling

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/tools` | POST | Unified tool router |
| `/api/chat` | POST | Streaming chat |
| `/api/auth/google` | GET | OAuth initiation |
| `/api/auth/status` | GET | Connection status |
| `/api/evaluation/run` | POST | Run test cases |

---

## 🎯 What It Does

1. **Smart Assistant**: Understands natural language requests and routes to appropriate tools
2. **Calendar Management**: Full CRUD for calendar events with conflict detection
3. **Email Integration**: Read, search, and compose emails with AI assistance
4. **Document Analysis**: Upload and query documents using Gemini's multimodal capabilities
5. **Evaluation Framework**: Test and measure router accuracy with 40 predefined cases

---

## 📝 Notes

- Sessions are in-memory (lost on server restart)
- Google OAuth tokens stored per session
- Document uploads limited to 50MB
- Designed as a prototype for production integration

---

Part of Imperion AI

