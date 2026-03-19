export interface ChatSession {
  id: string;
  userId: string;
  orgId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources: ChatSource[] | null;
  createdAt: string;
}

export interface ChatSource {
  type: 'metadata' | 'document';
  name: string;
  category?: string;
  relevance?: number;
}

export interface ChatRequest {
  message: string;
  orgId: string;
  sessionId?: string;
  targetCrm?: string;
}

export interface ChatResponse {
  response: string;
  sessionId: string;
  sources: ChatSource[];
  targetCrm?: string;
}
