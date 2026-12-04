import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  KeyRound,
  Send,
  Sparkles,
  Square,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { ApiError, api } from '../api';
import type { AppSettings, ChatMessage, WordDetail } from '../types';
import { Markdown } from './Markdown';
import { cn } from '../utils';

const QUICK_PROMPTS = [
  '用这个词造三个不同场景的句子',
  '它最自然的搭配和用法是什么？',
  '和它的近义词有什么区别？',
  '给我一个联想记忆法',
];

interface ChatPanelProps {
  word: WordDetail;
  settings: AppSettings;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
  onClearChat: () => void;
}

function timeOf(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(time);
}

export function ChatPanel({ word, settings, onRefresh, onOpenSettings, onClearChat }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(word.chat);
  const [input, setInput] = useState('');
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');
  const [keyMissing, setKeyMissing] = useState(false);
  const streamingRef = useRef(false);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    if (!streamingRef.current) setMessages(word.chat);
  }, [word.chat]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, draft, streaming]);

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 148)}px`;
  }, [input]);

  function strictlyNearBottom(): boolean {
    const node = scrollRef.current;
    if (!node) return true;
    return node.scrollHeight - node.scrollTop - node.clientHeight < 90;
  }

  const handleScroll = () => {
    stickToBottomRef.current = strictlyNearBottom();
  };

  const send = async (raw?: string) => {
    const content = (raw ?? input).trim();
    if (!content || streaming) return;

    if (!settings.llm.hasApiKey) {
      setKeyMissing(true);
      setError('还没有配置 DeepSeek API Key。配置后就能结合词典和笔记，和 AI 一起弄懂这个词。');
      onOpenSettings();
      return;
    }

    setError('');
    setKeyMissing(false);
    const controller = new AbortController();
    abortRef.current = controller;
    const localUser: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      content,
      at: new Date().toISOString(),
    };

    stickToBottomRef.current = true;
    setMessages((current) => [...current, localUser]);
    setInput('');
    setDraft('');
    setStreaming(true);
    streamingRef.current = true;

    let started = false;
    let assistantText = '';
    let streamError = '';

    try {
      await api.streamChat(word.id, content, {
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === 'start') {
            started = true;
            setMessages((current) =>
              current.map((message) => (message.id === localUser.id ? event.userMessage : message)),
            );
          } else if (event.type === 'delta') {
            assistantText += event.content;
            if (mountedRef.current) setDraft(assistantText);
          } else if (event.type === 'done') {
            if (mountedRef.current) {
              setMessages((current) => [...current, event.message]);
              setDraft('');
            }
          } else if (event.type === 'error') {
            streamError = event.error;
          }
        },
      });

      if (streamError) throw new Error(streamError);
    } catch (caught) {
      const aborted = caught instanceof DOMException && caught.name === 'AbortError';
      const apiError = caught instanceof ApiError ? caught : null;

      if (!started) {
        setMessages((current) => current.filter((message) => message.id !== localUser.id));
        setInput((current) => current || content);
      }
      if (!aborted) {
        if (apiError?.code === 'missing_api_key') setKeyMissing(true);
        setError(
          aborted
            ? ''
            : apiError?.message ||
                (caught instanceof Error ? caught.message : '这次对话没有成功，请稍后重试。'),
        );
      }
    } finally {
      streamingRef.current = false;
      abortRef.current = null;
      if (mountedRef.current) {
        setStreaming(false);
        setDraft('');
      }
      try {
        await onRefresh();
      } catch {
        // A refresh failure should not erase the conversation on screen.
      }
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const hasKey = settings.llm.hasApiKey;
  const showKeySetup = !hasKey || keyMissing;
  const isEmpty = messages.length === 0 && !streaming;

  return (
    <aside className="chat-panel">
      <div className="chat-head">
        <div className="chat-avatar">
          <Sparkles size={17} />
        </div>
        <div className="chat-heading">
          <h2>AI 学习搭档</h2>
          <p>
            <span className="chat-model">{settings.llm.model}</span>
            <span className="chat-dot">·</span>
            结合释义与笔记
          </p>
        </div>
        <button
          type="button"
          className="icon-button chat-clear"
          title="清空对话"
          aria-label="清空对话"
          onClick={onClearChat}
          disabled={messages.length === 0 || streaming}
        >
          <Trash2 size={16} />
        </button>
      </div>

      <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll}>
        {isEmpty ? (
          <div className="chat-empty">
            <div className="chat-empty-mark">
              <WandSparkles size={22} />
            </div>
            <h3>和 AI 一起弄懂这个词</h3>
            <p>
              它已经读到了 <strong>{word.term}</strong>
              {word.hasDictionary ? ' 的词典释义' : ''}
              {word.note.trim() ? '和你写的笔记' : ''}。问它任何问题，或从下面开始：
            </p>
            <div className="quick-prompts">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  type="button"
                  key={prompt}
                  className="quick-prompt"
                  onClick={() => void send(prompt)}
                  disabled={streaming}
                >
                  <Sparkles size={13} />
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="chat-messages">
            {messages.map((message) => (
              <div key={message.id} className={cn('chat-message', `role-${message.role}`)}>
                <div className="message-avatar">
                  {message.role === 'assistant' ? <Sparkles size={13} /> : '我'}
                </div>
                <div className="message-content">
                  <div className="message-meta">
                    <span>{message.role === 'assistant' ? 'vnote AI' : '你'}</span>
                    <span>{timeOf(message.at)}</span>
                  </div>
                  {message.role === 'assistant' ? (
                    <Markdown content={message.content} className="chat-markdown" />
                  ) : (
                    <div className="user-text">{message.content}</div>
                  )}
                </div>
              </div>
            ))}

            {streaming && (
              <div className="chat-message role-assistant is-streaming">
                <div className="message-avatar">
                  <Sparkles size={13} />
                </div>
                <div className="message-content">
                  <div className="message-meta">
                    <span>vnote AI</span>
                    <span>正在思考</span>
                  </div>
                  {draft ? (
                    <>
                      <Markdown content={draft} className="chat-markdown" />
                      <span className="stream-caret" />
                    </>
                  ) : (
                    <div className="typing-dots" aria-label="AI 正在回复">
                      <span />
                      <span />
                      <span />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showKeySetup ? (
        <div className="chat-setup">
          <div className="chat-setup-icon">
            <KeyRound size={16} />
          </div>
          <div>
            <strong>先配置 DeepSeek API Key</strong>
            <p>Key 只保存在你的电脑上。没有 Key 也可以查词、发音和写笔记。</p>
          </div>
          <button type="button" className="secondary-button small" onClick={onOpenSettings}>
            去设置
          </button>
        </div>
      ) : (
        error && (
          <div className="chat-error">
            <AlertCircle size={14} />
            <span>{error}</span>
            {keyMissing && (
              <button type="button" onClick={onOpenSettings}>
                设置
              </button>
            )}
          </div>
        )
      )}

      <div className={cn('chat-composer', !hasKey && 'is-disabled')}>
        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder={hasKey ? '问点什么，或让它帮你用这个词造句…' : '配置 API Key 后即可对话'}
          disabled={!hasKey}
          aria-label="给 AI 发消息"
        />
        <div className="composer-foot">
          <span>
            {streaming ? (
              <span className="streaming-label">
                <span className="streaming-dot" />
                AI 正在回复
              </span>
            ) : (
              'Enter 发送 · Shift+Enter 换行'
            )}
          </span>
          {streaming ? (
            <button type="button" className="stop-button" onClick={stop}>
              <Square size={13} />
              停止
            </button>
          ) : (
            <button
              type="button"
              className="send-button"
              onClick={() => void send()}
              disabled={!input.trim() || !hasKey}
              aria-label="发送"
            >
              <Send size={16} />
            </button>
          )}
        </div>
      </div>

      {messages.length > 0 && !streaming && hasKey && (
        <div className="chat-footnote">
          <Check size={11} />
          对话会随单词一起保存
        </div>
      )}
    </aside>
  );
}
