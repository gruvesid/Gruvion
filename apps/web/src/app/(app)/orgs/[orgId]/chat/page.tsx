'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import {
  Send,
  Bot,
  User,
  ArrowLeft,
  Plus,
  Clock,
  ExternalLink,
  Loader2,
  ChevronRight,
  Square,
  AlertCircle,
} from 'lucide-react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { useApi } from '@/hooks/useApi';
import { useConnections } from '@/hooks/useConnections';
import { OrbitLoader } from '@/components/orbit-loader';
import { formatInTimezone } from '@/lib/timezone';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: { type: string; name: string }[];
  created_at?: string;
}

interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface OrgInfo {
  orgName: string;
  instanceUrl: string;
  connectionStatus: string;
  metadataStatus: string;
}

export default function ChatPage() {
  const params = useParams();
  const orgId = params.orgId as string;
  const { apiFetch, apiStream, isReady } = useApi();
  const { hasLLM, loading: connectionsLoading } = useConnections();

  const [orgInfo, setOrgInfo] = useState<OrgInfo | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [showSessions, setShowSessions] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Load org info and sessions on mount
  const loadInitialData = useCallback(async () => {
    try {
      const [orgData, sessionsData] = await Promise.all([
        apiFetch(`/api/orgs/${orgId}`),
        apiFetch(`/api/chat/sessions?orgId=${orgId}`),
      ]);

      setOrgInfo({
        orgName: orgData.orgName || orgData.orgId || 'Unknown Org',
        instanceUrl: orgData.instanceUrl || '',
        connectionStatus: orgData.connectionStatus || 'unknown',
        metadataStatus: orgData.metadataStatus || 'pending',
      });

      const sessionList: ChatSession[] = sessionsData.sessions || [];
      setSessions(sessionList);

      // Load the most recent session if exists
      if (sessionList.length > 0) {
        const latestSession = sessionList[0];
        setCurrentSessionId(latestSession.id);
        await loadSessionMessages(latestSession.id);
      }
    } catch (error) {
      console.error('Failed to load initial data:', error);
    } finally {
      setLoadingHistory(false);
    }
  }, [apiFetch, orgId]);

  useEffect(() => {
    if (!isReady) return;
    loadInitialData();
  }, [isReady, loadInitialData]);

  const loadSessionMessages = async (sessionId: string) => {
    try {
      const data = await apiFetch(`/api/chat/sessions/${sessionId}/messages`);
      const msgs: Message[] = (data.messages || []).map((m: any) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        sources: m.sources
          ? typeof m.sources === 'string'
            ? JSON.parse(m.sources)
            : m.sources
          : undefined,
        created_at: m.created_at,
      }));
      setMessages(msgs);
    } catch (error) {
      console.error('Failed to load messages:', error);
    }
  };

  const switchSession = async (session: ChatSession) => {
    setCurrentSessionId(session.id);
    setMessages([]);
    setShowSessions(false);
    await loadSessionMessages(session.id);
  };

  const startNewChat = () => {
    setCurrentSessionId(null);
    setMessages([]);
    setShowSessions(false);
    textareaRef.current?.focus();
  };

  const stopStreaming = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStreaming(false);
    setLoading(false);
  };

  const handleSend = async () => {
    if (!input.trim() || loading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input.trim(),
    };

    const assistantId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantId,
      role: 'assistant',
      content: '',
    };

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setInput('');
    setLoading(true);
    setStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const stream = apiStream('/api/chat/stream', {
        method: 'POST',
        body: JSON.stringify({
          message: userMessage.content,
          orgId,
          sessionId: currentSessionId,
        }),
        signal: controller.signal,
      });

      for await (const event of stream) {
        if (event.type === 'session') {
          if (event.sessionId && !currentSessionId) {
            setCurrentSessionId(event.sessionId);
            apiFetch(`/api/chat/sessions?orgId=${orgId}`).then((res) => {
              setSessions(res.sessions || []);
            });
          }
        } else if (event.type === 'sources') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, sources: event.sources } : m
            )
          );
        } else if (event.type === 'chunk') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content + event.content }
                : m
            )
          );
        } else if (event.type === 'done') {
          // Final content (in case accumulated differently)
          if (event.full_content) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: event.full_content } : m
              )
            );
          }
        } else if (event.type === 'error') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: `Error: ${event.message}` }
                : m
            )
          );
        }
      }
    } catch (error: any) {
      if (error.name !== 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: m.content || `Error: ${error.message || 'Failed to connect to the server.'}` }
              : m
          )
        );
      }
    } finally {
      abortControllerRef.current = null;
      setStreaming(false);
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex h-full">
      {/* Sessions Sidebar */}
      <div
        className={cn(
          'border-r bg-card flex flex-col transition-all duration-200',
          showSessions ? 'w-72' : 'w-0 overflow-hidden'
        )}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h3 className="font-medium text-sm">Agent Chat History</h3>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={startNewChat}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-auto">
          {sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground p-4">No previous Agent Chats</p>
          ) : (
            sessions.map((session) => (
              <button
                key={session.id}
                onClick={() => switchSession(session)}
                className={cn(
                  'w-full text-left px-4 py-3 border-b hover:bg-accent transition-colors',
                  currentSessionId === session.id && 'bg-accent'
                )}
              >
                <p className="text-sm font-medium truncate">{session.title}</p>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <Clock className="h-3 w-3" />
                  {formatInTimezone(session.updated_at || session.created_at, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Agent Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header with Org Info */}
        <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 border-b bg-card">
          <Button variant="ghost" size="icon" className="h-9 w-9 sm:h-8 sm:w-8 shrink-0 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0" asChild>
            <Link href={`/orgs/${orgId}`}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 sm:h-8 sm:w-8 shrink-0 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0"
            onClick={() => setShowSessions(!showSessions)}
          >
            {showSessions ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <Bot className="h-4 w-4" />
            )}
          </Button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-semibold truncate">Agent Chat</h1>
              {orgInfo && (
                <Badge variant="outline" className="text-xs shrink-0">
                  {orgInfo.metadataStatus === 'completed' ? 'Ready' : orgInfo.metadataStatus}
                </Badge>
              )}
            </div>
            {orgInfo && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate font-medium">{orgInfo.orgName}</span>
                <span className="shrink-0">-</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
                <span className="truncate">{orgInfo.instanceUrl}</span>
              </div>
            )}
          </div>

          <Button variant="outline" size="sm" className="shrink-0" onClick={startNewChat}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            New conversation
          </Button>
        </div>

        {/* LLM not configured banner */}
        {!connectionsLoading && !hasLLM && (
          <Alert className="mx-4 mt-3 border-amber-300 bg-amber-50/50 dark:bg-amber-900/10">
            <AlertCircle className="h-4 w-4 text-amber-600" />
            <AlertDescription className="text-amber-700 dark:text-amber-400">
              Agent Chat requires an LLM.{' '}
              <Link href="/llm" className="font-semibold underline">Connect an LLM</Link> in the sidebar to start chatting.
            </AlertDescription>
          </Alert>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-auto p-4 sm:p-6 space-y-6">
          {loadingHistory ? (
            <div className="flex justify-center py-12">
              <OrbitLoader size="sm" />
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-12">
              <Bot className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Start a conversation</h3>
              <p className="text-muted-foreground mb-6 max-w-md mx-auto">
                Ask about your Salesforce metadata, get migration advice, or explore your org
                components.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  'How many custom objects do I have?',
                  'List my Apex triggers',
                  'Generate a migration plan',
                ].map((suggestion) => (
                  <Button
                    key={suggestion}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setInput(suggestion);
                      textareaRef.current?.focus();
                    }}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={cn(
                'flex gap-3',
                msg.role === 'user' ? 'justify-end' : 'justify-start'
              )}
            >
              {msg.role === 'assistant' && (
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                  <Bot className="h-4 w-4 text-primary" />
                </div>
              )}
              <div
                className={cn(
                  'max-w-[80%] rounded-lg px-4 py-3',
                  msg.role === 'user'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted'
                )}
              >
                {msg.role === 'assistant' ? (
                  <div className="prose prose-sm dark:prose-invert max-w-none">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                  </div>
                ) : (
                  <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                )}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-border/50">
                    <p className="text-xs text-muted-foreground mb-1">Sources:</p>
                    <div className="flex flex-wrap gap-1">
                      {msg.sources.map((s, i) => (
                        <Badge key={i} variant="outline" className="text-xs">
                          {s.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {msg.role === 'user' && (
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-secondary flex items-center justify-center">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                <Bot className="h-4 w-4 text-primary" />
              </div>
              <div className="bg-muted rounded-lg px-4 py-3">
                <div className="flex space-x-1">
                  <div className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce" />
                  <div className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.1s]" />
                  <div className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.2s]" />
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="border-t p-3 sm:p-4">
          <div className="flex gap-2 max-w-4xl mx-auto px-0 sm:px-2">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about your Salesforce migration..."
              className="min-h-[44px] max-h-32 resize-none"
              rows={1}
            />
            <Button onClick={handleSend} disabled={!input.trim() || loading} size="icon">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
