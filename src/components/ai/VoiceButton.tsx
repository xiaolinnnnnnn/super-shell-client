import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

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

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** 语音输入：浏览器支持时真实识别，不支持时提示手动输入 */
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

  const stop = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setVoiceState("idle");
  };

  const start = () => {
    baseRef.current = useChatStore.getState().draft;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      toast.info("当前版本暂不支持语音输入", "请手动输入内容");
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
        denied ? "麦克风权限被拒绝" : "语音识别暂不可用",
        denied ? "请在系统设置中允许访问麦克风，或手动输入" : "请手动输入内容，或稍后重试",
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
      toast.info("无法启动语音识别", "请手动输入内容");
    }
  };

  const toggle = () => {
    if (voiceState === "listening") {
      stop();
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
            <Icon name="mic" aria-hidden />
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
