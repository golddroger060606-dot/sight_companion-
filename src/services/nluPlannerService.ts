import { GoogleGenAI } from '@google/genai';
import { AgentTask, FoodOrderStage, BookingStage, ChatMessage } from '../types/sightCompanion';

const getApiKey = () => {
  if (typeof process !== 'undefined' && process.env && process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env.VITE_GEMINI_API_KEY || '';
  }
  return '';
};

let aiInstance: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const key = getApiKey();
  if (!aiInstance && key) {
    aiInstance = new GoogleGenAI({ apiKey: key });
  }
  return aiInstance;
}

const CHAT_MODEL = 'gemini-2.0-flash';

export interface AssistantPlanResult {
  intent: string;
  spokenResponse: string;
  fullChatResponse?: string;
  actionType:
    | 'camera_start'
    | 'camera_stop'
    | 'describe_scene'
    | 'local_obstacles_summary'
    | 'system_status'
    | 'volume_louder'
    | 'rate_slower'
    | 'find_object'
    | 'emergency'
    | 'order_food'
    | 'book_ride'
    | 'confirm_action'
    | 'cancel_action'
    | 'repeat'
    | 'general_chat'
    | 'navigate'
    | 'where_am_i'
    | 'create_task';
  targetItem?: string;
  targetDestination?: string;
  isAmbiguousDestination?: boolean;
  ambiguousOptions?: string[];
  createdTask?: AgentTask;
}

export async function planAssistantAction(
  userInput: string,
  context: {
    isCameraActive: boolean;
    pendingTasks: AgentTask[];
    conversationHistory?: ChatMessage[];
    userProfile?: {
      userName: string;
      visualCondition: string;
    };
  }
): Promise<AssistantPlanResult> {
  const lower = userInput.trim().toLowerCase();

  // Instant local intents for speed and zero latency
  if (['cancel', 'abort', 'no'].includes(lower)) {
    return {
      intent: 'action.cancel',
      actionType: 'cancel_action',
      spokenResponse: 'Action cancelled.',
    };
  }

  if (['yes', 'confirm', 'proceed', 'place order', 'book it', 'sure'].includes(lower)) {
    return {
      intent: 'action.confirm',
      actionType: 'confirm_action',
      spokenResponse: 'Processing authorization...',
    };
  }

  if (lower.includes('repeat') || lower.includes('say again')) {
    return {
      intent: 'audio.repeat',
      actionType: 'repeat',
      spokenResponse: 'Repeating last announcement.',
    };
  }

  if (lower === 'louder' || lower.includes('speak louder') || lower.includes('volume up')) {
    return {
      intent: 'audio.louder',
      actionType: 'volume_louder',
      spokenResponse: 'Increasing volume.',
    };
  }

  if (lower === 'slower' || lower.includes('speak slower') || lower.includes('slow down')) {
    return {
      intent: 'audio.slower',
      actionType: 'rate_slower',
      spokenResponse: 'Slowing speech rate.',
    };
  }

  if (lower === 'status' || lower.includes('system status') || lower.includes('self test')) {
    return {
      intent: 'system.status',
      actionType: 'system_status',
      spokenResponse: 'Checking system status.',
    };
  }

  if (lower === 'stop' || lower.includes('stop camera') || lower.includes('close camera') || lower.includes('turn off camera')) {
    return {
      intent: 'camera.stop',
      actionType: 'camera_stop',
      spokenResponse: 'Camera stopped.',
    };
  }

  if (lower === 'start' || lower.includes('start camera') || lower.includes('turn on camera') || lower.includes('open camera')) {
    return {
      intent: 'camera.start',
      actionType: 'camera_start',
      spokenResponse: 'Starting camera and local detector.',
    };
  }

  if (lower.includes('emergency') || lower.includes('help me') || lower.includes('call 911') || lower.includes('i fell') || lower.includes('sos')) {
    return {
      intent: 'emergency.trigger',
      actionType: 'emergency',
      spokenResponse: 'Calling for emergency assistance.',
    };
  }

  if (lower.includes('describe the scene') || lower.includes('describe scene') || lower.includes('describe surroundings')) {
    return {
      intent: 'vision.describe_scene',
      actionType: 'describe_scene',
      spokenResponse: 'Requesting optional online scene description.',
    };
  }

  if (
    lower.includes('what is around me') ||
    lower.includes("what's around me") ||
    lower.includes('around me') ||
    lower.includes('what is ahead') ||
    lower.includes("what's ahead") ||
    lower.includes('look around')
  ) {
    return {
      intent: 'vision.local_summary',
      actionType: 'local_obstacles_summary',
      spokenResponse: 'Checking local obstacle tracker.',
    };
  }

  if (lower.includes('where am i') || lower.includes("what's my location") || lower.includes('current address')) {
    return {
      intent: 'navigation.where_am_i',
      actionType: 'where_am_i',
      spokenResponse: 'Checking current GPS location.',
    };
  }

  // Navigation routing
  if (
    lower.includes('navigate to') ||
    lower.includes('directions to') ||
    lower.includes('route to') ||
    lower.includes('walk to') ||
    lower.startsWith('take me to')
  ) {
    const match = userInput.match(/(?:navigate\s+to|directions\s+to|route\s+to|walk\s+to|take\s+me\s+to)\s+([^.,?!]+)/i);
    let dest = match && match[1] ? match[1].trim() : '';

    if (!dest || dest.toLowerCase() === 'store' || dest.toLowerCase() === 'pharmacy') {
      const optionA = dest ? `${dest} on Market Street` : 'Market Street Pharmacy';
      const optionB = dest ? `${dest} on Mission Street` : 'Mission Street Pharmacy';
      return {
        intent: 'navigation.disambiguate',
        actionType: 'navigate',
        isAmbiguousDestination: true,
        ambiguousOptions: [optionA, optionB],
        spokenResponse: `Did you mean ${optionA} or ${optionB}?`,
      };
    }

    return {
      intent: 'navigation.route',
      actionType: 'navigate',
      targetDestination: dest,
      spokenResponse: `Setting route to ${dest}.`,
    };
  }

  // Find object
  if (lower.includes('find') || lower.includes('where is my') || lower.includes('where are my') || lower.includes('keys') || lower.includes('wallet') || lower.includes('cane') || lower.includes('phone')) {
    let item = 'keys';
    if (lower.includes('wallet')) item = 'wallet';
    else if (lower.includes('cane')) item = 'white cane';
    else if (lower.includes('phone')) item = 'phone';
    else if (lower.includes('glasses')) item = 'glasses';
    else if (lower.includes('mug') || lower.includes('cup')) item = 'cup';
    else {
      const match = userInput.match(/find\s+(?:my\s+)?([a-zA-Z0-9\s]+)/i);
      if (match && match[1]) item = match[1].trim();
    }

    return {
      intent: 'vision.find_object',
      actionType: 'find_object',
      targetItem: item,
      spokenResponse: `Searching for ${item}.`,
    };
  }

  // Food Order
  if (lower.includes('order') || lower.includes('food') || lower.includes('lunch') || lower.includes('dinner') || lower.includes('coffee') || lower.includes('pizza')) {
    const isCoffee = lower.includes('coffee');
    const isPizza = lower.includes('pizza');
    const itemTitle = isCoffee ? 'Dark Roast Coffee' : isPizza ? '12-inch Margherita Pizza' : 'Warm Chicken Harvest Bowl';
    const vendor = isCoffee ? 'Corner Cafe' : isPizza ? 'Bella Napoli' : 'Daily Feast';
    const subtotal = isCoffee ? 4.5 : isPizza ? 18.0 : 12.5;
    const tax = isCoffee ? 0.45 : isPizza ? 1.6 : 1.15;
    const deliveryFee = isCoffee ? 1.5 : 2.5;
    const totalAmount = Number((subtotal + tax + deliveryFee).toFixed(2));
    const promptText = `Should I place this order for $${totalAmount.toFixed(2)}?`;

    const foodTask: AgentTask = {
      id: `task-food-${Date.now()}`,
      intent: 'food.order',
      title: `Order ${itemTitle}`,
      description: `${itemTitle} from ${vendor}`,
      status: 'awaiting_confirmation',
      stage: 'USER_PAYMENT_PROMPT' as FoodOrderStage,
      requiresConfirmation: true,
      confirmationDetails: {
        summary: `${itemTitle} from ${vendor}`,
        itemDetails: `1x ${itemTitle}`,
        subtotal,
        tax,
        deliveryOrBookingFee: deliveryFee,
        amount: totalAmount,
        currency: '$',
        recipientOrVendor: vendor,
        timeEstimate: isCoffee ? '10 mins' : '25 mins',
        actionRequired: 'Say YES or CONFIRM to complete payment.',
        promptSpokenText: promptText,
      },
      steps: [
        { seq: 1, tool: 'food.search', status: 'done', detail: `Stage 1 [SEARCH]: Located ${itemTitle} at ${vendor}` },
        { seq: 2, tool: 'food.select', status: 'done', detail: `Stage 2 [SELECT]: Selected 1x ${itemTitle}` },
        { seq: 3, tool: 'food.checkout', status: 'done', detail: `Stage 3 [CHECKOUT]: Subtotal $${subtotal}, Tax $${tax}, Delivery $${deliveryFee}. Total $${totalAmount.toFixed(2)}` },
        { seq: 4, tool: 'payment.prompt', status: 'running', detail: `Stage 4 [USER_PAYMENT_PROMPT]: "${promptText}"` },
        { seq: 5, tool: 'payment.execute', status: 'pending', detail: 'Stage 5 [CONFIRMATION]: Awaiting user authorization' },
      ],
      createdAt: Date.now(),
    };

    return {
      intent: 'food.order',
      actionType: 'order_food',
      spokenResponse: `${itemTitle} from ${vendor}. ${promptText}`,
      createdTask: foodTask,
    };
  }

  // Rides & Bookings
  if (lower.includes('ride') || lower.includes('uber') || lower.includes('cab') || lower.includes('taxi') || lower.includes('book') || lower.includes('hotel')) {
    const isHotel = lower.includes('hotel');
    const title = isHotel ? 'Book Queen Room at Grand Hotel' : 'Book Sedan Ride to Destination';
    const vendor = isHotel ? 'Grand Downtown Hotel' : 'City Ride / Waymo';
    const subtotal = isHotel ? 140.0 : 15.0;
    const tax = isHotel ? 14.0 : 1.2;
    const bookingFee = isHotel ? 10.0 : 2.0;
    const totalAmount = Number((subtotal + tax + bookingFee).toFixed(2));
    const promptText = `Should I confirm this booking for $${totalAmount.toFixed(2)}?`;

    const bookingTask: AgentTask = {
      id: `task-book-${Date.now()}`,
      intent: 'ride.book',
      title,
      description: isHotel ? '1 Night • Check-in Today' : 'Sedan pickup at current GPS location',
      status: 'awaiting_confirmation',
      stage: 'USER_CONFIRMATION_PROMPT' as BookingStage,
      requiresConfirmation: true,
      confirmationDetails: {
        summary: `${title} via ${vendor}`,
        itemDetails: isHotel ? '1x Standard Queen Room' : '1x Sedan (Arrives in 4 mins)',
        subtotal,
        tax,
        deliveryOrBookingFee: bookingFee,
        amount: totalAmount,
        currency: '$',
        recipientOrVendor: vendor,
        timeEstimate: isHotel ? 'Check-in 3:00 PM' : '4 mins',
        actionRequired: 'Say YES or CONFIRM to finalize booking.',
        promptSpokenText: promptText,
      },
      steps: [
        { seq: 1, tool: 'booking.search', status: 'done', detail: `Stage 1 [SEARCH]: Verified availability at ${vendor}` },
        { seq: 2, tool: 'booking.select', status: 'done', detail: 'Stage 2 [SELECT]: Selected optimal available tier' },
        { seq: 3, tool: 'booking.prepare', status: 'done', detail: `Stage 3 [PREPARE_BOOKING]: Locked fare: Total $${totalAmount.toFixed(2)}` },
        { seq: 4, tool: 'booking.prompt', status: 'running', detail: `Stage 4 [USER_CONFIRMATION_PROMPT]: "${promptText}"` },
        { seq: 5, tool: 'booking.execute', status: 'pending', detail: 'Stage 5 [CONFIRMATION]: Pending transaction authorization' },
      ],
      createdAt: Date.now(),
    };

    return {
      intent: 'ride.book',
      actionType: 'book_ride',
      spokenResponse: `${title}. ${promptText}`,
      createdTask: bookingTask,
    };
  }

  // Gemini Conversational NLU via gemini-2.0-flash
  const ai = getGenAI();
  if (ai) {
    try {
      const historyContext = (context.conversationHistory || [])
        .slice(-6)
        .map((m) => `${m.sender === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
        .join('\n');

      const userName = context.userProfile?.userName || 'Alex Morgan';

      const prompt = `You are the conversational assistive AI engine for "Sight Companion", a smart vision assistant for blind and low-vision users. User: ${userName}.

Conversation history:
${historyContext || 'No previous messages.'}

User query: "${userInput}"

Provide a concise, helpful, direct response suitable for text chat and speech synthesis.
Respond ONLY with this exact JSON structure (no markdown code blocks):
{
  "actionType": "general_chat",
  "spokenResponse": "Concise verbal response under 25 words",
  "fullChatResponse": "Helpful detailed response"
}`;

      const res = await ai.models.generateContent({
        model: CHAT_MODEL,
        contents: prompt,
        config: {
          temperature: 0.3,
          maxOutputTokens: 512,
        },
      });

      const rawText = res.text || '{}';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawText);

      return {
        intent: 'chat.general',
        actionType: 'general_chat',
        spokenResponse: parsed.spokenResponse || 'Here is what I found.',
        fullChatResponse: parsed.fullChatResponse || parsed.spokenResponse || 'Understood.',
      };
    } catch (e) {
      console.warn('Gemini conversational NLU fallback:', e);
    }
  }

  return {
    intent: 'chat.general',
    actionType: 'general_chat',
    spokenResponse: `I received your request: "${userInput}".`,
    fullChatResponse: `Received command: "${userInput}". Ready for next instruction.`,
  };
}
