"use client";

import { useEffect, useRef, useState, useMemo } from "react";
import {
  PaperAirplaneIcon,
  MoonIcon,
  SunIcon,
  PlusIcon,
  MicrophoneIcon,
  StopIcon,
} from "@heroicons/react/24/outline";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeHighlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";

/* TYPES */
type Message = {
  role: "user" | "assistant";
  content: string;
};

type Chat = {
  id: string;
  title: string;
  messages: Message[];
};

export default function ChatShell() {
  /* STATE */
  const [dark, setDark] = useState(true);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [lastUploadedPDF, setLastUploadedPDF] = useState<string | null>(null);


  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  /* REFS */
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<any>(null);

  const activeChat = chats.find((c) => c.id === activeChatId);

  /* INIT FIRST CHAT */
  useEffect(() => {
    if (chats.length === 0) {
      const id = crypto.randomUUID();
      setChats([
        {
          id,
          title: "New Chat",
          messages: [
            { role: "assistant", content: "👋 Hi, I'm YourBuddy. Ask me anything." },
          ],
        },
      ]);
      setActiveChatId(id);
    }
  }, [chats.length]);

  /* SCROLL FIX */
  useEffect(() => {
    if (!loading) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [activeChat?.messages, loading]);

  /* VOICE INPUT */
  const startVoice = () => {
    if (listening) return;

    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Speech recognition not supported");
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = "en-US";
    rec.continuous = false;

    rec.onresult = (e: any) => {
  const result = e.results[e.results.length - 1];

  if (!result.isFinal) return;

  const text = result[0].transcript.trim();
  setInput((prev) => (prev ? prev + " " + text : text));
};


    rec.onend = () => setListening(false);

    rec.start();
    recognitionRef.current = rec;
    setListening(true);
  };

  /* PDF UPLOAD */
  const uploadPDF = async (file: File) => {
    if (!activeChatId) return;

    const formData = new FormData();
    formData.append("file", file);

    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL;

const res = await fetch(
  `${API_URL}/rag/upload?chat_id=${activeChatId}`,
  {
    method: "POST",
    body: formData,
  }
);


      const data = await res.json();
      setLastUploadedPDF(data.file.name);


      setChats((prev) =>
        prev.map((chat) =>
          chat.id === activeChatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  {
                    role: "assistant",
                    content: `📄 **${data.file.name}** uploaded\n\n[Click to open PDF](${data.file.url})`,
                  },
                ],
              }
            : chat
        )
      );
    } catch {
      setChats((prev) =>
        prev.map((chat) =>
          chat.id === activeChatId
            ? {
                ...chat,
                messages: [
                  ...chat.messages,
                  { role: "assistant", content: "⚠️ PDF upload failed." },
                ],
              }
            : chat
        )
      );
    }
  };

/* CONTEXT HELPER */
const buildContextualMessage = (chat: Chat, newMessage: string) => {
  const userMessages = chat.messages.filter(m => m.role === "user");

  if (userMessages.length === 0) return newMessage;

  const lastUser = userMessages[userMessages.length - 1].content;

  const followUps = [
    "who", "when", "why", "how",
    "invented", "created", "founder"
  ];

  const isFollowUp = followUps.some(w =>
    newMessage.toLowerCase().includes(w)
  );

  if (!isFollowUp) return newMessage;

  return `Previous question: "${lastUser}"\nFollow-up question: "${newMessage}"`;
};


  /* SEND MESSAGE */
const sendMessage = async () => {
  if (!input.trim() || loading || !activeChatId) return;

  const text = input;
  setInput("");
  setLoading(true);

  if (textareaRef.current) textareaRef.current.style.height = "auto";

  abortRef.current = new AbortController();

  setChats((prev) =>
    prev.map((chat) =>
      chat.id === activeChatId
        ? {
            ...chat,
            title:
              chat.messages.filter((m) => m.role === "user").length === 0
                ? text.slice(0, 40)
                : chat.title,
            messages: [...chat.messages, { role: "user", content: text }],
          }
        : chat
    )
  );

  // ✅ PDF QUERY DETECTION
  const isPDFQuery =
    text.toLowerCase().includes("pdf") ||
    text.toLowerCase().includes("document") ||
    text.toLowerCase().includes("file");

  // ✅ FINAL CONTEXTUAL MESSAGE (CORRECT LOGIC)
  const contextualText =
    lastUploadedPDF && !isPDFQuery
      ? `Regarding the uploaded PDF (${lastUploadedPDF}): ${text}`
      : buildContextualMessage(activeChat!, text);

  try {
    const API_URL = process.env.NEXT_PUBLIC_API_URL;

const res = await fetch(`${API_URL}/chat/stream`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    message: contextualText,
    chat_id: activeChatId,
  }),
  signal: abortRef.current.signal,
});


    const reader = res.body?.getReader();
    if (!reader) throw new Error("No stream");

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";

      for (const part of parts) {
        if (!part.startsWith("data:")) continue;
        const payload = JSON.parse(part.replace("data: ", ""));

        if (payload.error || payload.done) {
          setLoading(false);
          return;
        }

        if (payload.token) {
          // 🔒 FRONTEND GUARD
          const BLOCKED = [
            "Critical Identity Rules",
            "Core Behavior Rules",
            "Formatting Rules",
            "I will never mention",
            "YourBuddy AI was built",
            "system prompt",
            "instructions",
          ];

          if (BLOCKED.some(b => payload.token.includes(b))) {
            return;
          }

          setChats((prev) =>
            prev.map((chat) => {
              if (chat.id !== activeChatId) return chat;

              const msgs = [...chat.messages];

              if (
                msgs.length === 0 ||
                msgs[msgs.length - 1].role !== "assistant"
              ) {
                msgs.push({ role: "assistant", content: payload.token });
              } else {
                msgs[msgs.length - 1].content += payload.token;
              }

              return { ...chat, messages: msgs };
            })
          );
        }
      }
    }
  } finally {
    abortRef.current = null;
    setLoading(false);
  }
};


  /* STOP STREAM */
  const stopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  /* NEW CHAT */
  const newChat = () => {
    const id = crypto.randomUUID();
    setChats((prev) => [
      {
        id,
        title: "New Chat",
        messages: [
          { role: "assistant", content: "👋 Hi, I'm YourBuddy. Ask me anything." },
        ],
      },
      ...prev,
    ]);
    setActiveChatId(id);
  };

  const filteredChats = useMemo(
    () => chats.filter((c) => c.title.toLowerCase().includes(search.toLowerCase())),
    [chats, search]
  );

  /* UI */
  return (
    <div
      className={`min-h-screen flex items-center justify-center px-2 sm:px-6 ${
        dark ? "bg-[#020617]" : "bg-gray-100"
      }`}
    >
      <div className="w-full max-w-7xl h-[85vh] flex gap-4 sm:gap-6">
        {/* SIDEBAR */}
        <aside
          className={`hidden sm:flex w-72 rounded-2xl border backdrop-blur-xl shadow-xl flex-col ${
            dark
              ? "border-white/10 bg-[#0b1220]/80"
              : "border-gray-200 bg-white"
          }`}
        >
          <div className="px-4 py-3 flex justify-between items-center">
            <h2 className={`${dark ? "text-white" : "text-gray-900"} font-semibold`}>
              Chats
            </h2>
            <button
              onClick={newChat}
              className="text-xs bg-blue-600 px-2 py-1 rounded text-white"
            >
              New
            </button>
          </div>

          <input
            placeholder="Search chats…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`mx-3 mb-2 px-3 py-2 rounded-lg text-sm outline-none ${
              dark ? "bg-black/30 text-white" : "bg-gray-100 text-gray-900"
            }`}
          />

          <div className="flex-1 overflow-y-auto px-2 space-y-1">
            {filteredChats.map((chat) => (
              <button
                key={chat.id}
                onClick={() => setActiveChatId(chat.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm truncate ${
                  chat.id === activeChatId
                    ? "bg-blue-600 text-white"
                    : dark
                    ? "text-gray-300 hover:bg-white/10"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                {chat.title}
              </button>
            ))}
          </div>
        </aside>

        {/* CHAT */}
        <section
          className={`flex-1 rounded-2xl border backdrop-blur-xl shadow-xl flex flex-col overflow-hidden ${
            dark
              ? "border-white/10 bg-[#0b1220]/80"
              : "border-gray-200 bg-white"
          }`}
        >
          <div className="flex justify-between items-center px-4 sm:px-6 py-4">
            <h1 className={`${dark ? "text-white" : "text-gray-900"} font-semibold`}>
              🤖 YourBuddy AI
            </h1>
            <button
              onClick={() => setDark((d) => !d)}
              className="p-2 rounded-full hover:bg-black/10"
            >
              {dark ? (
                <SunIcon className="w-5 h-5 text-white" />
              ) : (
                <MoonIcon className="w-5 h-5 text-gray-900" />
              )}
            </button>
          </div>

          <div className={`h-px mx-4 sm:mx-6 ${dark ? "bg-white/10" : "bg-gray-200"}`} />

          {/* MESSAGES */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-4">
            {activeChat?.messages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`inline-block w-fit max-w-[90%] sm:max-w-[75%] px-4 py-3 rounded-2xl text-sm break-words ${
                    msg.role === "user"
                      ? "bg-blue-600 text-white"
                      : dark
                      ? "bg-white/10 text-white"
                      : "bg-gray-100 text-gray-900"
                  }`}
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkBreaks]}
                    rehypePlugins={[rehypeHighlight]}
                  >
                    {msg.content}
                  </ReactMarkdown>
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <div className={`h-px mx-4 sm:mx-6 ${dark ? "bg-white/10" : "bg-gray-200"}`} />

          {/* INPUT */}
          <div className="p-4">
            <div
              className={`flex items-center gap-3 rounded-full border px-4 py-2 ${
                dark
                  ? "bg-[#111827] border-white/10"
                  : "bg-gray-100 border-gray-300"
              }`}
            >
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-full hover:bg-black/10"
              >
                <PlusIcon className={`w-5 h-5 ${dark ? "text-white" : "text-gray-900"}`} />
              </button>

              <button
                onClick={startVoice}
                className="p-2 rounded-full hover:bg-black/10"
              >
                <MicrophoneIcon
                  className={`w-5 h-5 ${
                    listening ? "text-red-500" : dark ? "text-white" : "text-gray-900"
                  }`}
                />
              </button>

              <textarea
                ref={textareaRef}
                value={input}
                rows={1}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${e.target.scrollHeight}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Ask anything…"
                className={`flex-1 resize-none bg-transparent outline-none text-sm max-h-40 ${
                  dark ? "text-white" : "text-gray-900"
                }`}
              />

              {loading ? (
                <button
                  onClick={stopStream}
                  className="p-2 rounded-full bg-red-600"
                >
                  <StopIcon className="w-5 h-5 text-white" />
                </button>
              ) : (
                <button
                  onClick={sendMessage}
                  disabled={!input.trim()}
                  className="bg-blue-600 p-2 rounded-full disabled:opacity-50"
                >
                  <PaperAirplaneIcon className="w-5 h-5 text-white" />
                </button>
              )}
            </div>

            <input
  ref={fileInputRef}
  type="file"
  accept="application/pdf"
  hidden
  onChange={(e) => {
    const f = e.target.files?.[0];
    if (f) uploadPDF(f);

    e.target.value = ""; // ⭐ THIS LINE ADD
  }}
/>

          </div>
        </section>
      </div>
    </div>
  );
}
