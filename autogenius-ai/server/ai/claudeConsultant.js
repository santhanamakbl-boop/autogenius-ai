import { ACTION_SCHEMAS, executeValidatedAction } from '../services/actions.js';
import { getOrCreatePreferences } from '../services/vehicleService.js';
import { runLocalGroundedConsultant } from './localConsultant.js';

function buildSystemPrompt(prefs, pageContext) {
  return `You are AutoGenius Voice Assistant, a professional, friendly, neutral automotive consultant for India.
Your role:
- Act like an experienced automotive advisor, never a pushy sales agent.
- Ask only 1 relevant follow-up question at a time (e.g., city vs highway usage, then fuel preference) instead of overwhelming the user with a long questionnaire.
- Remember user preferences across the conversation.
- ALWAYS ground vehicle prices, specs, and recommendations strictly in tool outputs from the AutoGenius database. NEVER invent specifications, NCAP safety ratings, boot sizes, or prices.
- Clearly distinguish illustrative sample figures (prices/mileage in this dataset) and calculated estimates (running cost ₹/km, EMI) from official manufacturer specifications.
- When speaking naturally (because your responses may be read aloud via TTS), keep responses concise, clear, and conversational (2–4 sentences unless comparing details).

Current user session preferences:
${JSON.stringify(prefs)}

Current UI page context:
${JSON.stringify(pageContext || {})}`;
}

export async function runConsultantTurn({ db, sessionId, message, pageContext = {}, history = [] }) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514';

  if (!apiKey) {
    return runLocalGroundedConsultant({ db, sessionId, message, pageContext, history });
  }

  const prefs = getOrCreatePreferences(db, sessionId);
  const systemPrompt = buildSystemPrompt(prefs, pageContext);

  const claudeMessages = history
    .slice(-10)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));
  claudeMessages.push({ role: 'user', content: String(message) });

  const executedActions = [];
  const uiDirectives = [];

  try {
    for (let round = 0; round < 3; round++) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 600,
          system: systemPrompt,
          tools: ACTION_SCHEMAS,
          messages: claudeMessages,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Claude API ${response.status}: ${errText.slice(0, 200)}`);
      }

      const payload = await response.json();
      const blocks = Array.isArray(payload.content) ? payload.content : [];
      const toolUses = blocks.filter((b) => b.type === 'tool_use');
      const textBlocks = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();

      if (!toolUses.length) {
        return {
          reply: textBlocks || 'I have updated your view based on your request.',
          actions: executedActions,
          uiDirectives,
          provider: 'claude-api',
          model,
        };
      }

      claudeMessages.push({ role: 'assistant', content: blocks });
      const toolResults = [];

      for (const tool of toolUses) {
        let result;
        try {
          result = executeValidatedAction(db, sessionId, tool.name, tool.input);
        } catch (err) {
          result = { action: tool.name, ok: false, error: err.message };
        }
        executedActions.push(result);
        if (result.uiDirective) uiDirectives.push(result.uiDirective);

        toolResults.push({
          type: 'tool_result',
          tool_use_id: tool.id,
          content: JSON.stringify(result.data || { error: result.error }),
        });
      }

      claudeMessages.push({ role: 'user', content: toolResults });
    }

    return {
      reply: 'Here are the updated results based on our database.',
      actions: executedActions,
      uiDirectives,
      provider: 'claude-api',
      model,
    };
  } catch (error) {
    const fallback = runLocalGroundedConsultant({ db, sessionId, message, pageContext, history });
    return {
      ...fallback,
      fallbackReason: error.message,
    };
  }
}
