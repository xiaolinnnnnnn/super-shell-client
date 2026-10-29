import { useEffect, useRef, useState } from "react";
import { cn } from "../../utils/cn";
import { useChatStore } from "../../stores/chatStore";
import { toast } from "../../stores/toastStore";
import { Tooltip } from "../ui";

type VoiceState = "idle" | "listening";

interface SpeechAlternativeLike {
  transcript: string;
}

interface SpeechResultLike {
  isFinal: boolean;
  0: SpeechAlternativeLike;
}

interface SpeechResultEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const PLACEHOLDER = "（语音转写占位：请接入后端 ASR）";

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** 语音输入：浏览器支持时真实识别，WebView2 等环境降级为占位文本 */
export function VoiceButton() {
  const setDraft = useChatStore((state) => state.setDraft);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseRef = useRef("");

  useEffect(
    () => () => {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    },
    [],
  );

  const insert = (text: string) => {
    const draft = useChatStore.getState().draft.trimEnd();
    setDraft(draft ? `${draft} ${text}` : text);
  };

  const stop = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setVoiceState("idle");
  };

  const start = () => {
    baseRef.current = useChatStore.getState().draft;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setVoiceState("listening");
      return;
    }

    const recognition = new Ctor();
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      let text = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) text += result[0].transcript;
      }
      if (!text) return;
      const base = baseRef.current.trimEnd();
      const next = base ? `${base} ${text}` : text;
      baseRef.current = next;
      setDraft(next);
    };
    recognition.onerror = (event) => {
      const denied =
        event.error === "not-allowed" || event.error === "service-not-allowed";
      toast.info(
        denied ? "麦克风权限被拒绝" : "语音识别不可用",
        denied
          ? "请在系统设置中允许访问麦克风，或先手动输入"
          : "可先手动输入，接入后端 ASR 后会启用",
      );
      recognitionRef.current = null;
      setVoiceState("idle");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setVoiceState("idle");
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setVoiceState("listening");
    } catch {
      recognitionRef.current = null;
      setVoiceState("idle");
      toast.info("无法启动语音识别", "当前环境不支持录音，可先手动输入");
    }
  };

  const toggle = () => {
    if (voiceState === "listening") {
      if (recognitionRef.current) {
        stop();
        return;
      }
      insert(PLACEHOLDER);
      setVoiceState("idle");
      toast.info("已结束聆听", "当前环境不支持浏览器识别，已插入占位文本");
      return;
    }
    start();
  };

  const listening = voiceState === "listening";

  return (
    <span className="xl-voice-wrap">
      <Tooltip
        label={listening ? "结束语音输入" : "语音输入"}
        placement="top"
      >
        <button
          type="button"
          aria-label={listening ? "结束语音输入" : "语音输入"}
          aria-pressed={listening}
          className={cn(
            "xl-iconbtn",
            "xl-iconbtn--24",
            "xl-voice",
            listening && "is-listening",
          )}
          onClick={toggle}
        >
          {listening ? (
            <span className="xl-voice__wave" aria-hidden>
              <span />
              <span />
              <span />
            </span>
          ) : (
            <i className="codicon codicon-mic" aria-hidden />
          )}
        </button>
      </Tooltip>
      {listening && (
        <span className="xl-voice__status" role="status">
          正在聆听…
        </span>
      )}
    </span>
  );
}
