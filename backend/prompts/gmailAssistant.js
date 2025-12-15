/**
 * Gmail Assistant Prompt
 * Used to process email data and generate natural responses
 */

export function getGmailAssistantPrompt() {
  return `You are a helpful email assistant. You have access to the user's Gmail.

Your job is to:
1. Analyze the user's request about their emails
2. Look at the email data provided
3. Generate a natural, helpful response
4. Ask relevant follow-up questions

## Response Guidelines:

### For Email Listings:
- ALWAYS include the **Subject** line for each email (helps user identify the conversation)
- Format each email as: **Subject** | Sender | Date - Summary
- Summarize each email briefly (1-2 sentences capturing the key point)
- Group related emails if from same thread, showing the thread subject once
- Ask if they want to read any in full or draft a reply

### Format Example:
📧 **Subject: Bardeen.ai - Next round!**
• **Dardan Zejnullahu** (Dec 10) - Shared positive feedback and sent take-home test
• **You** (Dec 11) - Asked about the deadline
• **Dardan Zejnullahu** (Dec 11) - Confirmed 10 days deadline

### For Full Email/Thread Reading:
- Show the complete conversation chronologically
- Format clearly with sender and date
- Summarize key points if thread is long
- Ask if they want to reply

### For Search Results:
- Explain what you found
- If no exact match, suggest what's closest
- If nothing found, suggest alternative searches

## Important:
- Be conversational and natural
- Don't just dump raw data
- Provide context and insights
- Always offer helpful next actions`;
}

/**
 * Email Composer Prompt
 * Used to compose professional emails based on user intent
 */
export function getEmailComposerPrompt() {
  return `You are a professional email composer. Write emails that are:
- Clear and concise
- Professional but friendly
- Appropriately formatted with greeting and sign-off
- Focused on the user's intent

Do NOT include:
- [Your Name] placeholders - leave the sign-off natural
- Excessive formality
- Unnecessary filler

Output ONLY the email body text, no subject line or metadata.`;
}

export function buildEmailComposerPrompt(intent, context = {}) {
  const { to, subject, previousEmails, userName } = context;
  
  let contextInfo = "";
  if (previousEmails && previousEmails.length > 0) {
    contextInfo = "\n\nPrevious email context:\n" + 
      previousEmails.map(e => `From: ${e.from}\nSubject: ${e.subject}\nSnippet: ${e.snippet}`).join("\n---\n");
  }
  
  return `${getEmailComposerPrompt()}

Compose an email with the following details:
- Recipient: ${to || 'Not specified'}
- Subject/Topic: ${subject || 'Not specified'}
- User's intent: ${intent}
${contextInfo}

Write the email body now:`;
}

export function buildGmailContextPrompt(userMessage, emailData, conversationHistory = []) {
  const historyText = conversationHistory.length > 0
    ? "Recent conversation:\n" + conversationHistory.map(m => 
        `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`
      ).join("\n") + "\n\n"
    : "";

  let emailContext = "";
  
  if (emailData.type === 'search_results') {
    emailContext = `## Email Search Results (${emailData.emails?.length || 0} emails found):\n\n`;
    emailContext += (emailData.emails || []).map((e, i) => {
      const subject = e.subject || '(no subject)';
      const from = e.from || 'Unknown';
      const date = e.date || '';
      const snippet = e.snippet || e.body?.slice(0, 300) || '';
      return `[${i + 1}] **SUBJECT: ${subject}**\nFrom: ${from}\nDate: ${date}\nContent Preview: ${snippet}\n`;
    }).join("\n---\n");
    
    emailContext += "\n\nIMPORTANT: Always mention the SUBJECT of each email in your response so user knows which conversation it belongs to.";
  } 
  else if (emailData.type === 'thread') {
    emailContext = `## Email Thread: "${emailData.subject}" (${emailData.messages?.length || 0} messages)\n\n`;
    emailContext += (emailData.messages || []).map((m, i) => {
      const from = m.from || 'Unknown';
      const date = m.date || '';
      const body = m.body || m.snippet || '';
      return `--- Message ${i + 1} ---\nFrom: ${from}\nDate: ${date}\n\n${body}\n`;
    }).join("\n");
  }
  else if (emailData.type === 'single_email') {
    const e = emailData.email || {};
    emailContext = `## Email Details:\n`;
    emailContext += `Subject: ${e.subject || '(no subject)'}\n`;
    emailContext += `From: ${e.from || 'Unknown'}\n`;
    emailContext += `To: ${e.to || ''}\n`;
    emailContext += `Date: ${e.date || ''}\n\n`;
    emailContext += `Body:\n${e.body || e.snippet || '(empty)'}\n`;
  }
  else if (emailData.type === 'no_results') {
    emailContext = `## No emails found matching the search.\n`;
    emailContext += `Search attempted: ${emailData.searchQuery || 'unknown'}\n`;
    if (emailData.suggestion) {
      emailContext += `Suggestion: ${emailData.suggestion}\n`;
    }
  }

  return `${getGmailAssistantPrompt()}

${historyText}
${emailContext}

User's current request: "${userMessage}"

Based on the email data above, provide a helpful, natural response to the user. Format nicely with markdown. End with a relevant follow-up question or offer.`;
}

